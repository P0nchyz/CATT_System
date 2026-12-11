import { describe, expect, it } from "vitest";
import { ApiRequestError, toApiRequestError } from "./api-error";

describe("toApiRequestError", () => {
  it("parses an API problem body and exposes grouped field errors", () => {
    const err = toApiRequestError({
      status: 400,
      data: {
        status: 400,
        code: "validation_failed",
        title: "Validation failed",
        requestId: "r1",
        errors: [
          { path: "email", message: "bad" },
          { path: "email", message: "worse" },
          { path: "name", message: "required" },
        ],
      },
    });
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err.code).toBe("validation_failed");
    expect(err.requestId).toBe("r1");
    expect(err.fieldErrors).toEqual({ email: ["bad", "worse"], name: ["required"] });
  });

  it("synthesizes an error for non-API responses (e.g. a proxy page)", () => {
    expect(
      toApiRequestError({ status: 502, data: "<html>Bad gateway</html>" }).problem,
    ).toMatchObject({
      status: 502,
      code: "internal",
    });
    expect(toApiRequestError({ statusCode: 404 }).code).toBe("not_found");
  });

  it("treats a missing response as a network error", () => {
    expect(toApiRequestError(new TypeError("fetch failed")).problem).toMatchObject({
      status: 0,
      code: "unavailable",
    });
  });

  it("is idempotent", () => {
    const err = toApiRequestError({ status: 401 });
    expect(toApiRequestError(err)).toBe(err);
  });
});
