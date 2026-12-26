import pathlib
p = pathlib.Path("src/lib/shiftExport.test.ts")
addition = r'''

import "fake-indexeddb/auto";
import { getDatabase } from "../storage/db";
import { createCheckInLog } from "../storage/repositories/logs";
import { exportShiftLog, verifyShiftSignature } from "./shiftExport";
import { getDevicePublicKeyB64 } from "./enrolment";

describe("Integration: PatrolEvent export and signature", () => {
  it("creates a PatrolEvent, exports shift log, verifies signature", async () => {
    const db = await getDatabase();
    await db.logs.clear();
    await createCheckInLog({
      siteId: "site-1",
      guardId: "guard-1",
      timestampUtc: new Date().toISOString(),
      status: "ALL_CLEAR",
      locationMethod: "GPS",
      gps: { lat: 0.3475, lng: 32.5825, accuracyMeters: 10 },
      notes: "",
      source: "SCAN",
      companyId: "comp-1",
      deviceId: "dev-1",
    } as any);
    const file = await exportShiftLog("dev-1", "comp-1", "2026-12-25");
    const pub = await getDevicePublicKeyB64();
    const ok = await verifyShiftSignature(file, pub);
    expect(ok).toBe(true);
    expect(file.events.length).toBeGreaterThan(0);
  });
});
'''
p.write_text(p.read_text() + addition)
print("done")
