import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: {
    globals: true,
    root: "./",
    include: ["test/e2e/**/*.e2e-spec.ts"],
    testTimeout: 30_000,
    fileParallelism: false,
    alias: {
      "@/*": resolve(__dirname, "./src/*"),
    },
  },
  plugins: [
    swc.vite({
      module: { type: "es6" },
    }),
  ],
});
