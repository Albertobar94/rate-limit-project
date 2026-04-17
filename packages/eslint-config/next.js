import base from "./base.js";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...base,
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      // Next.js specific rules can be added here
    },
  },
];
