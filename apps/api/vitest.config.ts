import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: {
    globals: true,
    root: "./",
    include: ["test/**/*.spec.ts"],
    exclude: ["test/e2e/**"],
    alias: {
      "@/*": resolve(__dirname, "./src/*"),
    },
  },
});
