import base from "./base.js";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...base,
  {
    files: ["**/*.ts"],
    rules: {
      // NestJS uses constructor injection heavily — allow empty constructors
      "no-useless-constructor": "off",
    },
  },
];
