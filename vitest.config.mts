import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": src("./src"),
      // `server-only` throws outside a React Server environment; tests run in plain Node.
      "server-only": src("./src/test/server-only.ts"),
    },
  },
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
