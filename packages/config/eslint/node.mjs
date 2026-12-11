import base from "./base.mjs";
import boundaries from "eslint-plugin-boundaries";

/**
 * Backend architecture, enforced on imports (cwd must be the backend package root):
 *
 *   app      src/*.ts, a file category (composition roots: AppModule, main, worker, ...)
 *   domain   src/domain/<module>   business modules
 *   shared   src/shared/<module>   cross-cutting building blocks (audit, http, security, ...)
 *   prisma / config / generated    infrastructure everyone may use
 *
 * - Layering: domain -> shared -> infra. Shared never imports domain; nothing imports app.
 * - Encapsulation: a domain/shared module is reached from outside ONLY through its
 *   `index.ts`. Files inside the same module may import each other freely.
 */
const elements = [
  { type: "domain", pattern: "src/domain/*", partialMatch: false, capture: ["name"] },
  { type: "shared", pattern: "src/shared/*", partialMatch: false, capture: ["name"] },
  { type: "prisma", pattern: "src/prisma", partialMatch: false },
  { type: "config", pattern: "src/config", partialMatch: false },
  { type: "generated", pattern: "src/generated", partialMatch: false },
];

const publicEntry = { file: { categories: "public" } };

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...base,
  {
    files: ["src/**/*.ts"],
    plugins: { boundaries },
    settings: {
      "import/resolver": { typescript: { alwaysTryTypes: true } },
      "boundaries/elements": elements,
      "boundaries/files": [
        { pattern: "src/*.ts", category: "app" },
        { pattern: "**/index.ts", category: "public" },
      ],
    },
    rules: {
      // Every file must belong to an element: a new top-level folder has to be classified here.
      "boundaries/no-unknown-files": 2,
      "boundaries/dependencies": [
        2,
        {
          default: "disallow",
          policies: [
            // npm packages and node: built-ins are not restricted by this config.
            {
              allow: { to: { module: { origin: ["external", "core"] } } },
            },
            // Composition roots wire everything together.
            {
              from: { file: { categories: "app" } },
              allow: {
                to: [
                  { file: { categories: "app" } },
                  { element: { type: ["domain", "shared"] }, ...publicEntry },
                  { element: { type: ["prisma", "config", "generated"] } },
                ],
              },
            },
            {
              from: { element: { type: "domain" } },
              allow: {
                to: [
                  // Other modules (own files are "internal" and always allowed).
                  { element: { type: ["domain", "shared"] }, ...publicEntry },
                  { element: { type: ["prisma", "config", "generated"] } },
                ],
              },
            },
            {
              from: { element: { type: "shared" } },
              allow: {
                to: [
                  { element: { type: "shared" }, ...publicEntry },
                  { element: { type: ["prisma", "config", "generated"] } },
                ],
              },
            },
            {
              from: { element: { type: "prisma" } },
              allow: { to: { element: { type: ["config", "generated"] } } },
            },
            // `config` and `generated` depend on nothing local.
          ],
        },
      ],
    },
  },
];
