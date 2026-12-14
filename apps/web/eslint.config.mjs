import base from "@CATT_System/config/eslint/vue.mjs";

export default [
  ...(Array.isArray(base) ? base : [base]),
  {
    // Prettier owns the layout of templates (it keeps inline elements tight, which these rules
    // would flag as warnings).
    files: ["**/*.vue"],
    rules: { "vue/html-indent": "off", "vue/html-closing-bracket-newline": "off" },
  },
  {
    // The service worker runs in its own global scope (`self`), not in a page.
    files: ["public/sw.js"],
    languageOptions: { globals: { self: "readonly" } },
  },
];
