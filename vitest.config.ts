import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // DOM tests (components) run in jsdom; IndexedDB is faked per test file.
    environment: "jsdom",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    restoreMocks: true,
  },
});