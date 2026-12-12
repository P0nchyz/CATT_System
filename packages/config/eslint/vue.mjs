import base from "./base.mjs";
import vue from "eslint-plugin-vue";
import vueParser from "vue-eslint-parser";
import tseslint from "typescript-eslint";
import globals from "globals";

export default [
  ...base,
  ...vue.configs["flat/recommended"],
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      // <script lang="ts"> blocks
      parserOptions: { parser: tseslint.parser },
      globals: { ...globals.browser },
    },
  },
  {
    // TypeScript already reports undefined names, and Nuxt auto-imports (useApi, ref, ...)
    // are unknown to ESLint.
    files: ["**/*.ts", "**/*.vue"],
    rules: { "no-undef": "off" },
  },
  {
    // Prettier owns formatting.
    files: ["**/*.vue"],
    rules: {
      "vue/singleline-html-element-content-newline": "off",
      "vue/multiline-html-element-content-newline": "off",
      "vue/max-attributes-per-line": "off",
      "vue/html-self-closing": "off",
    },
  },
  {
    // Nuxt names these files by convention (pages/index.vue, layouts/default.vue, ...).
    files: ["**/pages/**/*.vue", "**/layouts/**/*.vue", "**/app.vue", "**/error.vue"],
    rules: { "vue/multi-word-component-names": "off" },
  },
];
