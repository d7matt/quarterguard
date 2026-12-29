import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { DATA_SCHEMA_VERSION } from "../types/domain";
import type { Site, Guard, CheckInLog } from "../types/domain";

/**
 * Shares a text/JSON/CSV file via the native Android/iOS share sheet when running
 * inside Capacitor, and falls back to a browser download on desktop/web.
 */
export async function shareOrDownloadText(
  filename: string,
  content: string,
  mimeType = "application/json",
  title?: string,
): Promise<"shared" | "downloaded"> {
  if (Capacitor.isNativePlatform()) {
    const saved = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: title ?? filename,
      url: saved.uri,
      dialogTitle: title ?? filename,
    });
    return "shared";
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

export interface ExportBlob {
  schemaVersion: number;
  exportTimestamp: string;
  sites: Site[];
  guards: Guard[];
  logs: CheckInLog[];
}

export function createExportBlob(sites: Site[], guards: Guard[], logs: CheckInLog[]): ExportBlob {
  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    exportTimestamp: new Date().toISOString(),
    sites: [...sites],
    guards: guards.map(({ pinHash: _pinHash, pinSalt: _pinSalt, ...rest }) => rest as Guard),
    logs: [...logs],
  };
}

export async function exportDataFromDB(): Promise<ExportBlob> {
  const db = await (await import("../storage/db")).getDatabase();
  const sites = await db.sites.toArray();
  const guards = await db.guards.toArray();
  const logs = await db.logs.toArray();
  return createExportBlob(sites, guards, logs);
}

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

export function validateImportBlob(blob: unknown): ValidationResult {
  const errors: string[] = [];

  if (!blob || typeof blob !== "object" || Array.isArray(blob)) {
    return { ok: false, errors: ["Import payload must be a JSON object."] };
  }

  const obj = blob as Record<string, unknown>;

  if (typeof obj.schemaVersion !== "number") {
    errors.push("Missing or invalid top-level schemaVersion");
  } else if (obj.schemaVersion !== DATA_SCHEMA_VERSION) {
    errors.push(
      `Unsupported schemaVersion: file has version ${obj.schemaVersion}, but this app requires version ${DATA_SCHEMA_VERSION}.`,
    );
  }

  if (!Array.isArray(obj.sites)) {
    errors.push("Missing or invalid 'sites' property (must be an array).");
  } else {
    obj.sites.forEach((site, index) => {
      const siteErrors = validateSiteRecord(site, index);
      errors.push(...siteErrors);
    });
  }

  if (!Array.isArray(obj.guards)) {
    errors.push("Missing or invalid 'guards' property (must be an array).");
  } else {
    obj.guards.forEach((guard, index) => {
      const guardErrors = validateGuardRecord(guard, index);
      errors.push(...guardErrors);
    });
  }

  if (!Array.isArray(obj.logs)) {
    errors.push("Missing or invalid 'logs' property (must be an array).");
  } else {
    obj.logs.forEach((log, index) => {
      const logErrors = validateLogRecord(log, index);
      errors.push(...logErrors);
    });
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

function validateSiteRecord(site: unknown, index: number): string[] {
  const errors: string[] = [];
  const prefix = `sites[${index}]`;

  if (!site || typeof site !== "object") {
    return [`${prefix}: site record must be an object.`];
  }

  const s = site as Record<string, unknown>;

  if (typeof s.id !== "string" || !s.id.trim()) errors.push(`${prefix}: missing or empty 'id'.`);
  if (typeof s.name !== "string" || !s.name.trim()) errors.push(`${prefix}: missing or empty 'name'.`);
  if (typeof s.clientName !== "string" || !s.clientName.trim()) errors.push(`${prefix}: missing or empty 'clientName'.`);
  if (typeof s.areaZone !== "string" || !s.areaZone.trim()) errors.push(`${prefix}: missing or empty 'areaZone'.`);
  if (typeof s.gateCode !== "string" || !s.gateCode.trim()) errors.push(`${prefix}: missing or empty 'gateCode'.`);
  if (typeof s.gateQrPayload !== "string" || !s.gateQrPayload.trim()) errors.push(`${prefix}: missing or empty 'gateQrPayload'.`);

  if (typeof s.checkInIntervalMinutes !== "number" || s.checkInIntervalMinutes < 5 || s.checkInIntervalMinutes > 1440) {
    errors.push(`${prefix}: 'checkInIntervalMinutes' must be a number between 5 and 1440.`);
  }

  if (typeof s.active !== "boolean") errors.push(`${prefix}: 'active' must be a boolean.`);
  if (typeof s.createdAt !== "string" || !s.createdAt.trim()) errors.push(`${prefix}: missing or empty 'createdAt'.`);
  if (typeof s.updatedAt !== "string" || !s.updatedAt.trim()) errors.push(`${prefix}: missing or empty 'updatedAt'.`);
  if (typeof s.schemaVersion !== "number") errors.push(`${prefix}: 'schemaVersion' must be a number.`);

  return errors;
}

function validateGuardRecord(guard: unknown, index: number): string[] {
  const errors: string[] = [];
  const prefix = `guards[${index}]`;

  if (!guard || typeof guard !== "object") {
    return [`${prefix}: guard record must be an object.`];
  }

  const g = guard as Record<string, unknown>;

  if (typeof g.id !== "string" || !g.id.trim()) errors.push(`${prefix}: missing or empty 'id'.`);
  if (typeof g.name !== "string" || !g.name.trim()) errors.push(`${prefix}: missing or empty 'name'.`);
  if (typeof g.badgeForceId !== "string" || !g.badgeForceId.trim()) errors.push(`${prefix}: missing or empty 'badgeForceId'.`);

  if (typeof g.role !== "string" || !["GUARD", "SUPERVISOR"].includes(g.role)) {
    errors.push(`${prefix}: 'role' must be "GUARD" or "SUPERVISOR".`);
  }

  if (typeof g.active !== "boolean") errors.push(`${prefix}: 'active' must be a boolean.`);
  if (typeof g.createdAt !== "string" || !g.createdAt.trim()) errors.push(`${prefix}: missing or empty 'createdAt'.`);
  if (typeof g.updatedAt !== "string" || !g.updatedAt.trim()) errors.push(`${prefix}: missing or empty 'updatedAt'.`);
  if (typeof g.schemaVersion !== "number") errors.push(`${prefix}: 'schemaVersion' must be a number.`);

  return errors;
}

function validateLogRecord(log: unknown, index: number): string[] {
  const errors: string[] = [];
  const prefix = `logs[${index}]`;

  if (!log || typeof log !== "object") {
    return [`${prefix}: log record must be an object.`];
  }

  const l = log as Record<string, unknown>;

  if (typeof l.id !== "string" || !l.id.trim()) errors.push(`${prefix}: missing or empty 'id'.`);
  if (typeof l.siteId !== "string" || !l.siteId.trim()) errors.push(`${prefix}: missing or empty 'siteId'.`);
  if (typeof l.guardId !== "string" || !l.guardId.trim()) errors.push(`${prefix}: missing or empty 'guardId'.`);

  if (typeof l.timestampUtc !== "string" || isNaN(Date.parse(l.timestampUtc))) {
    errors.push(`${prefix}: 'timestampUtc' must be a valid ISO 8601 date string.`);
  }

  if (typeof l.status !== "string" || !["ALL_CLEAR", "INCIDENT", "RELIEF_LATE"].includes(l.status)) {
    errors.push(`${prefix}: 'status' must be "ALL_CLEAR", "INCIDENT", or "RELIEF_LATE".`);
  }

  if (typeof l.locationMethod !== "string" || !["GPS", "MANUAL"].includes(l.locationMethod)) {
    errors.push(`${prefix}: 'locationMethod' must be "GPS" or "MANUAL".`);
  }

  if (typeof l.source !== "string" || !["QR", "MANUAL_SITE", "MANUAL_CODE"].includes(l.source)) {
    errors.push(`${prefix}: 'source' must be "QR", "MANUAL_SITE", or "MANUAL_CODE".`);
  }

  if (typeof l.createdAt !== "string" || !l.createdAt.trim()) errors.push(`${prefix}: missing or empty 'createdAt'.`);
  if (typeof l.schemaVersion !== "number") errors.push(`${prefix}: 'schemaVersion' must be a number.`);

  return errors;
}

export function parseAndValidateImportJson(jsonText: string): 
  | { ok: true; data: ExportBlob }
  | { ok: false; errors: string[] } {
  try {
    const parsed = JSON.parse(jsonText);
    const validation = validateImportBlob(parsed);
    if (!validation.ok) {
      return { ok: false, errors: validation.errors };
    }
    return { ok: true, data: parsed as ExportBlob };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON string.";
    return { ok: false, errors: [`JSON syntax error: ${msg}`] };
  }
}

export type RestoreResult =
  | { status: "SUCCESS"; sitesCount: number; guardsCount: number; logsCount: number }
  | { status: "CANCELLED" }
  | { status: "ERROR"; errors: string[] };

export async function executeGuardedRestore(
  blob: unknown,
  onConfirm: (summary: { sitesCount: number; guardsCount: number; logsCount: number }) => Promise<boolean>,
): Promise<RestoreResult> {
  const validation = validateImportBlob(blob);
  if (!validation.ok) {
    return { status: "ERROR", errors: validation.errors };
  }

  const validBlob = blob as ExportBlob;
  const summary = {
    sitesCount: validBlob.sites.length,
    guardsCount: validBlob.guards.length,
    logsCount: validBlob.logs.length,
  };

  const confirmed = await onConfirm(summary);
  if (!confirmed) {
    return { status: "CANCELLED" };
  }

  try {
    const db = await (await import("../storage/db")).getDatabase();

    await db.transaction("rw", [db.sites, db.guards, db.logs], async () => {
      await db.sites.clear();
      await db.guards.clear();
      await db.logs.clear();

      if (validBlob.sites.length > 0) {
        await db.sites.bulkAdd(validBlob.sites);
      }
      if (validBlob.guards.length > 0) {
        await db.guards.bulkAdd(validBlob.guards);
      }
      if (validBlob.logs.length > 0) {
        await db.logs.bulkAdd(validBlob.logs);
      }
    });

    return {
      status: "SUCCESS",
      ...summary,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database write error.";
    return { status: "ERROR", errors: [`Restore failed: ${msg}`] };
  }
}
