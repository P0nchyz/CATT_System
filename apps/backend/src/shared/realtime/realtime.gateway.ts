import type { IncomingMessage, Server } from "node:http";
import { ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost } from "@nestjs/core";
import type { EnvConfig } from "../../config/env.schema.js";
import { SOCKET_PATH } from "@CATT_System/contracts";
import { WebSocket, WebSocketServer } from "ws";
import { PrismaService } from "../../prisma/prisma.service.js";
import { DomainEvents, type DomainEvent } from "../events/index.js";
import { SessionRuntime, sessionLifetimes } from "../security/index.js";

/** What the server pushes: the domain events a browser tab may receive. */
const PUSHED = new Set([
  "message.created",
  "message.updated",
  "conversation.opened",
  "conversation.closed",
  "notification.created",
  "notification.read",
  "data.changed",
]);
const ALIVE_CHECK_MS = 60_000;

interface Client {
  socket: WebSocket;
  userId: string;
  sessionId: string;
  /** The tab is visible and focused (reported by the page; assumed until it says otherwise). */
  active: boolean;
}

/**
 * One authenticated websocket per tab at `SOCKET_PATH`. The browser connects with its session
 * cookie (same origin); the server only pushes. History and sending use HTTP.
 * Sockets are closed when their session ends or the account is disabled (checked each minute).
 * One server instance only: the connections live in this process.
 * Domains do not call this: they emit `DomainEvents` and the whitelisted ones are pushed to `recipients`.
 */
@Injectable()
export class RealtimeGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<Client>();
  private readonly production: boolean;
  private timer?: NodeJS.Timeout;
  private server?: Server;
  private readonly onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (new URL(req.url ?? "/", "http://x").pathname !== SOCKET_PATH) return;
    void this.accept(req, socket, head);
  };

  constructor(
    private readonly host: HttpAdapterHost,
    private readonly sessions: SessionRuntime,
    private readonly prisma: PrismaService,
    config: ConfigService<EnvConfig, true>,
    events: DomainEvents,
  ) {
    this.production = config.get("NODE_ENV") === "production";
    events.on((event) => this.push(event));
  }

  onApplicationBootstrap() {
    // Standalone contexts (seed, CLI) have no HTTP server: nothing to attach to.
    if (!this.host.httpAdapter) return;
    this.server = this.host.httpAdapter.getHttpServer() as Server;
    this.server.on("upgrade", this.onUpgrade);
    this.timer = setInterval(() => void this.dropStale(), ALIVE_CHECK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.server?.off("upgrade", this.onUpgrade);
    for (const c of this.clients) c.socket.terminate();
    this.wss.close();
  }

  /**
   * Is the user looking at the app: at least one open tab that is visible and focused? (This
   * process only.) Tabs in the background or in an unfocused window do not count, so browser push
   * still reaches the person.
   */
  isViewing(userId: string) {
    for (const c of this.clients) if (c.userId === userId && c.active) return true;
    return false;
  }

  private reject(socket: Duplex, status: string) {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }

  private async accept(req: IncomingMessage, socket: Duplex, head: Buffer) {
    try {
      // Same origin only: a page of another site cannot open the socket with the user's cookie.
      const origin = req.headers.origin;
      if (origin && !this.sameOrigin(origin, req.headers.host)) {
        return this.reject(socket, "403 Forbidden");
      }

      const auth = await this.authenticate(req);
      if (!auth) return this.reject(socket, "401 Unauthorized");

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { socket: ws, ...auth, active: true };
        this.clients.add(client);
        ws.on("close", () => this.clients.delete(client));
        ws.on("error", () => ws.terminate());
        // The only thing a page says: whether it is visible and focused. Anything else is ignored.
        ws.on("message", (raw) => {
          try {
            const m = JSON.parse(String(raw)) as { type?: unknown; active?: unknown };
            if (m.type === "presence" && typeof m.active === "boolean") client.active = m.active;
          } catch {
            // Not JSON: ignore.
          }
        });
      });
    } catch (error) {
      this.logger.warn(`Socket upgrade failed: ${String(error)}`);
      this.reject(socket, "400 Bad Request");
    }
  }

  /**
   * Same host (and port) as the API. In development the web app runs on another port of the same
   * machine and cannot be proxied, so only the hostname has to match there.
   */
  private sameOrigin(origin: string, host: string | undefined) {
    const from = new URL(origin);
    if (from.host === host) return true;
    return !this.production && from.hostname === host?.split(":")[0];
  }

  /** Loads the express session from the cookie, as for an HTTP request. */
  private async authenticate(req: IncomingMessage) {
    const res = new ServerResponse(req);
    await new Promise<void>((resolve, reject) =>
      this.sessions.middleware(req as never, res as never, (err?: unknown) =>
        err ? reject(err as Error) : resolve(),
      ),
    );
    const { session, sessionID } = req as unknown as {
      session?: { userId?: string; remember?: boolean; authenticatedAt?: number };
      sessionID: string;
    };
    if (!session?.userId) return null;
    const { absoluteMs } = sessionLifetimes(session.remember ?? false);
    if (Date.now() - (session.authenticatedAt ?? 0) > absoluteMs) return null;
    if (!(await this.accountActive(session.userId))) return null;
    return { userId: session.userId, sessionId: sessionID };
  }

  private async accountActive(userId: string) {
    const account = await this.prisma.account.findFirst({
      where: { userId, deletedAt: null, status: "ACTIVE", user: { deletedAt: null } },
      select: { userId: true },
    });
    return !!account;
  }

  private push(event: DomainEvent) {
    if (!PUSHED.has(event.type)) return;
    const payload = JSON.stringify({ type: event.type, ...event.data });
    const to = new Set(event.recipients);
    for (const c of this.clients) {
      if (to.has(c.userId) && c.socket.readyState === WebSocket.OPEN) c.socket.send(payload);
    }
  }

  /** Closes sockets whose session was destroyed or whose account is no longer active. */
  private async dropStale() {
    for (const c of [...this.clients]) {
      const stillThere = await new Promise<boolean>((resolve) =>
        this.sessions.store.get(c.sessionId, (err, s) => resolve(!err && !!s?.userId)),
      );
      if (!stillThere || !(await this.accountActive(c.userId)))
        c.socket.close(4401, "session ended");
    }
  }
}
