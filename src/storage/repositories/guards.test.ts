import { expect, test, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { createGuard, updateGuard, offboardGuard } from "./guards";
import { resetAllData } from "../dataService";

beforeEach(async () => {
  await resetAllData();
});

test("offboardGuard sets active=false, clears pinHash, records notes", async () => {
  const guard = await createGuard({
    name: "Guard Offboard",
    badgeForceId: "G-OFF",
    role: "GUARD",
    pin: "1234",
    issuedKit: ["Uniform x2", "Boots"],
  });

  // Set a real pinHash then revoke via offboard.
  await updateGuard(guard.id, { pinHash: "some-hash" });

  const offboarded = await offboardGuard(guard.id, "All kit returned. Final shift complete.");
  expect(offboarded).toBeDefined();
  expect(offboarded!.active).toBe(false);
  expect(offboarded!.pinHash).toBe("");
  expect(offboarded!.offboardedAt).toBeDefined();
  expect(offboarded!.clearanceNotes).toBe("All kit returned. Final shift complete.");

  // Separated staff can no longer sign in: pinHash is cleared (idempotent).
  const persisted = await offboardGuard(guard.id, "repeat");
  expect(persisted!.pinHash).toBe("");
});
