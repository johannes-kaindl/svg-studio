import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Standard ist `node`; ein Test, der DOM braucht, setzt in der Kopfzeile
// `// @vitest-environment happy-dom`.
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
  },
  resolve: {
    alias: {
      // Mock-Alias gehoert in vitest, NIE in tsconfig.json (PROF-OBS-08):
      obsidian: fileURLToPath(new URL("./tests/vendor/kit/obsidian-mock.ts", import.meta.url)),
    },
  },
});
