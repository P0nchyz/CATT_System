import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

export interface Prompter {
  /** Visible answer. */
  ask(question: string): Promise<string>;
  /** Hidden answer (no echo on a terminal). Asked twice on a terminal, once when piped. */
  askSecret(question: string): Promise<string>;
  close(): void;
}

export interface PromptStreams {
  input: Readable & { isTTY?: boolean; setRawMode?: (raw: boolean) => unknown };
  output: Writable;
}

/**
 * Prompts for the CLI. Secrets are never taken from flags (those end up in shell history
 * and process listings): they are typed without echo, or piped through stdin.
 */
export function createPrompter(streams: PromptStreams): Prompter {
  return streams.input.isTTY ? terminalPrompter(streams) : pipedPrompter(streams);
}

/** Piped stdin: one line per answer, read from a single shared reader. */
function pipedPrompter({ input, output }: PromptStreams): Prompter {
  const lines: string[] = [];
  const waiting: ((line: string | undefined) => void)[] = [];
  let closed = false;
  const rl = createInterface({ input, terminal: false });
  rl.on("line", (line) => {
    const next = waiting.shift();
    if (next) next(line);
    else lines.push(line);
  });
  rl.on("close", () => {
    closed = true;
    for (const next of waiting.splice(0)) next(undefined);
  });

  const readLine = () =>
    new Promise<string | undefined>((resolve) => {
      if (lines.length > 0) resolve(lines.shift());
      else if (closed) resolve(undefined);
      else waiting.push(resolve);
    });

  const ask = async (question: string) => {
    output.write(question);
    const line = await readLine();
    if (line === undefined) throw new Error("La entrada terminó antes de recibir la respuesta");
    return line.trim();
  };
  // Secrets are not trimmed: spaces may be part of a password.
  const askSecret = async (question: string) => {
    output.write(question);
    const line = await readLine();
    if (line === undefined) throw new Error("La entrada terminó antes de recibir la respuesta");
    return line;
  };
  return { ask, askSecret, close: () => rl.close() };
}

/** Interactive terminal: echoed questions via readline, secrets via raw keystrokes. */
function terminalPrompter({ input, output }: PromptStreams): Prompter {
  function ask(question: string) {
    const rl = createInterface({ input, output, terminal: true });
    return new Promise<string>((resolve) =>
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer.trim());
      }),
    );
  }

  function readHidden(question: string) {
    return new Promise<string>((resolve, reject) => {
      output.write(question);
      input.setRawMode?.(true);
      input.resume();
      let value = "";
      const finish = (done: () => void) => {
        input.setRawMode?.(false);
        input.pause();
        input.off("data", onData);
        output.write("\n");
        done();
      };
      const onData = (chunk: Buffer) => {
        for (const ch of chunk.toString("utf8")) {
          if (ch === "\r" || ch === "\n") return finish(() => resolve(value));
          if (ch === "\u0003") return finish(() => reject(new Error("Cancelado")));
          if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
          else if (ch >= " ") value += ch;
        }
      };
      input.on("data", onData);
    });
  }

  return {
    ask,
    async askSecret(question) {
      const first = await readHidden(question);
      const again = await readHidden("Repite la contraseña: ");
      if (first !== again) throw new Error("Las contraseñas no coinciden");
      return first;
    },
    close: () => undefined,
  };
}
