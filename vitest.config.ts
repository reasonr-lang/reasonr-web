import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@reasonr/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@reasonr/runtime": fileURLToPath(new URL("./packages/runtime/src/index.ts", import.meta.url)),
      "@reasonr/std-ui": fileURLToPath(new URL("./packages/std-ui/src/index.tsx", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["packages/*/test/**/*.test.ts", "packages/*/test/**/*.test.tsx"],
    setupFiles: ["packages/runtime/test/setup.ts"],
    // The packages' sources (plan 0061, C3): coverage-summary.json is the
    // badge's number.
    coverage: { provider: "v8", include: ["packages/*/src/**"], reporter: ["text-summary", "json-summary"] },
  },
});
