import base from "@CATT_System/config/eslint/vue.mjs";

export default [
  ...(Array.isArray(base) ? base : [base]),
  {
    // The service worker runs in its own global scope (`self`), not in a page.
    files: ["public/sw.js"],
    languageOptions: { globals: { self: "readonly" } },
  },
];
