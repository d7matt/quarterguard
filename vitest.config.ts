import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pure domain/data tests run in Node; IndexedDB is faked per test file.
    environment: "node",
    include: ["src/**/*.test.ts"],
    restoreMocks: true,
  },
});