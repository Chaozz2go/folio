import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    // Tests without DOM opt out with `// @vitest-environment node` at the top of the file.
    environment: "jsdom",
    // Build jsdom once per worker instead of once per test file. Each file still
    // gets its own module graph and globals (VM context), so isolation is kept.
    pool: "vmThreads",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
  },
});
