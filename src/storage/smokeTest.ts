import { createId, nowIso } from "../lib/id";
import {
  createCheckIn,
  createGuard,
  createSite,
  getLog,
  listGuards,
  listLogs,
  listSites,
  removeLog,
  removeGuard,
  removeSite,
} from "./dataService";

/**
 * Storage smoke test: writes one site, one guard and one check-in log, reads
 * them back, verifies the values, then cleans up. Safe to run in the app
 * (browser/Android) or in tests; it does not leave test rows behind.
 */
export async function runStorageSmokeTest(): Promise<{
  passed: boolean;
  checks: string[];
  error?: string;
}> {
  const checks: string[] = [];
  const marker = `smoke-${createId()}`;
  let siteId: string | undefined;
  let guardId: string | undefined;
  let logId: string | undefined;

  try {
    const site = await createSite({
      name: "Smoke Test Site",
      clientName: "Smoke Client",
      clientId: "smoke-client",
      areaZone: "Smoke Zone",
      checkInIntervalMinutes: 30,
      gateCode: marker,
      gateQrPayload: `AP1|${marker}`,
      active: true,
      lat: 0.3475,
      lng: 32.5825,
    });
    siteId = site.id;
    checks.push("create site");

    const guard = await createGuard({
      name: "Smoke Guard",
      badgeForceId: `SMK-${marker.slice(-6)}`,
      role: "GUARD",
      active: true,
    });
    guardId = guard.id;
    checks.push("create guard");

    const log = await createCheckIn({
      siteId,
      guardId,
      timestampUtc: nowIso(),
      status: "ALL_CLEAR",
      locationMethod: "MANUAL",
      manualLocation: { label: "Main gate" },
      source: "MANUAL_SITE",
    });
    logId = log.id;
    checks.push("create check-in log");

    const [sites, guards, logs] = await Promise.all([listSites(), listGuards(), listLogs()]);
    const storedSite = sites.find((item) => item.id === siteId);
    const storedGuard = guards.find((item) => item.id === guardId);
    const storedLog = logs.find((item) => item.id === logId);

    if (!storedSite) throw new Error("site not found after write");
    if (!storedGuard) throw new Error("guard not found after write");
    if (!storedLog) throw new Error("log not found after write");
    if (storedLog.status !== "ALL_CLEAR" || storedLog.locationMethod !== "MANUAL") {
      throw new Error("log fields did not round-trip");
    }
    if (storedLog.siteId !== siteId || storedLog.guardId !== guardId) {
      throw new Error("log foreign keys did not round-trip");
    }

    const fetched = await getLog(logId);
    if (!fetched || fetched.timestampUtc !== storedLog.timestampUtc) {
      throw new Error("single-log read did not match");
    }
    checks.push("read back site/guard/log");
    checks.push("verify foreign keys and fields");
    checks.push("verify single-log read");

    return { passed: true, checks };
  } catch (error) {
    return {
      passed: false,
      checks,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    // Clean up so repeated runs do not accumulate smoke rows.
    if (logId) await removeLog(logId);
    if (guardId) await removeGuard(guardId);
    if (siteId) await removeSite(siteId);
  }
}