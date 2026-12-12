import { PassThrough, Writable } from "node:stream";
import { createPrompter } from "./prompt.js";

function setup(lines: string) {
  const input = new PassThrough();
  const written: string[] = [];
  const output = new Writable({
    write(chunk, _enc, done) {
      written.push(chunk.toString());
      done();
    },
  });
  input.end(lines);
  return { prompter: createPrompter({ input, output }), written };
}

describe("piped prompter", () => {
  it("reads one line per answer, in order, trimming visible answers only", async () => {
    const { prompter } = setup("  ana  \n  secret with spaces \n");
    expect(await prompter.ask("Usuario: ")).toBe("ana");
    expect(await prompter.askSecret("Contraseña: ")).toBe("  secret with spaces ");
    prompter.close();
  });

  it("fails clearly when the input ends early", async () => {
    const { prompter } = setup("only one\n");
    await prompter.ask("a: ");
    await expect(prompter.askSecret("b: ")).rejects.toThrow(/entrada terminó/);
    prompter.close();
  });
});
