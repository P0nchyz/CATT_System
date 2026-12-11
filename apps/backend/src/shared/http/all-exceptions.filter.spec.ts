import {
  BadRequestException,
  HttpException,
  NotFoundException,
  type ArgumentsHost,
} from "@nestjs/common";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { AllExceptionsFilter } from "./all-exceptions.filter.js";

function run(exception: unknown) {
  const json = vi.fn();
  const res = {
    getHeader: () => "req-1",
    headersSent: false,
    status: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json,
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ method: "GET", originalUrl: "/x" }),
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return { status: res.status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] };
}

describe("AllExceptionsFilter", () => {
  it("maps HttpException status and message", () => {
    expect(run(new NotFoundException("no such user"))).toMatchObject({
      status: 404,
      body: { code: "not_found", detail: "no such user", requestId: "req-1" },
    });
  });

  it("joins class-validator style message arrays", () => {
    const { body } = run(new BadRequestException(["a is bad", "b is bad"]));
    expect(body.detail).toBe("a is bad; b is bad");
  });

  it("maps ZodError to field errors", () => {
    const err = z.object({ a: z.object({ b: z.string() }) }).safeParse({ a: {} }).error;
    const { status, body } = run(err);
    expect(status).toBe(400);
    expect(body.errors).toEqual([expect.objectContaining({ path: "a.b" })]);
  });

  it("maps Prisma unique violations to 409 without leaking the message", () => {
    const err = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed on (email)=(a@b.c)",
      {
        code: "P2002",
        clientVersion: "x",
      },
    );
    const { status, body } = run(err);
    expect(status).toBe(409);
    expect(JSON.stringify(body)).not.toContain("a@b.c");
  });

  it("lists failing components for 503 health responses", () => {
    const { body } = run(
      new HttpException(
        { details: { database: { status: "down" }, queue: { status: "up" } } },
        503,
      ),
    );
    expect(body).toMatchObject({ code: "unavailable", detail: "down: database" });
  });

  it("returns a generic 500 for unknown errors", () => {
    const { status, body } = run(new Error("db password is hunter2"));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("hunter2");
  });
});
