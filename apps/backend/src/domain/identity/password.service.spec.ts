import { IdentityError } from "./identity.errors.js";
import { PasswordService } from "./password.service.js";

describe("PasswordService", () => {
  const service = new PasswordService();

  it("hashes with argon2id and verifies", async () => {
    const hash = await service.hash("correct horse battery");
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await service.verify(hash, "correct horse battery")).toBe(true);
    expect(await service.verify(hash, "wrong horse battery")).toBe(false);
    expect(service.needsRehash(hash)).toBe(false);
  });

  it("treats a malformed hash as a failed verification", async () => {
    expect(await service.verify("not-a-hash", "whatever")).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await service.hash("same password 1")).not.toBe(await service.hash("same password 1"));
  });

  describe("assertAllowed", () => {
    const ctx = { username: "jvergara", names: ["Josefina", "Vergara"] };

    it("accepts a long unrelated password without composition rules", () => {
      expect(() => service.assertAllowed("alllowercasebutlong", ctx)).not.toThrow();
    });

    it.each([
      ["too short", "short"],
      ["too long", "x".repeat(129)],
      ["contains the username", "xx-JVergara-xx"],
      ["contains a name", "my josefina secret"],
    ])("rejects a password that is %s", (_l, password) => {
      expect(() => service.assertAllowed(password, ctx)).toThrow(IdentityError);
    });
  });
});
