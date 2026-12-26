import { expect, test } from "vitest";
import "fake-indexeddb/auto"; // THIS IS THE KEY!
import { runStorageSmokeTest } from "./smokeTest";

test("storage layer smoke test", async () => {
  const result = await runStorageSmokeTest();
  if (!result.passed) {
    throw new Error(result.error);
  }
  expect(result.passed).toBe(true);
});