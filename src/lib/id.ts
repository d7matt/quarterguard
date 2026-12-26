/**
 * Small helpers shared by the storage service.
 */

/**
 * Creates a unique local record id.
 * crypto.randomUUID is available in modern browsers/Android WebView; the
 * fallback keeps older WebViews working.
 */
export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Returns the current time as an ISO 8601 UTC string (for example 2026-12-24T18:30:00.000Z). */
export function nowIso(): string {
  return new Date().toISOString();
}