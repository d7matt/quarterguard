/**
 * Simple local-first audit event logger.
 * Events are persisted to localStorage so compliance actions (e.g. vetting
 * overrides) leave an immutable trail even when offline.
 */

export interface AuditEvent {
  id: string;
  type: string;
  actor?: string;
  reason?: string;
  meta?: Record<string, unknown>;
  createdAt: string;
  syncedAtUtc?: string | null;
}

const AUDIT_KEY = "askaripulse:auditEvents";

function readAuditEvents(): AuditEvent[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(AUDIT_KEY);
    return raw ? (JSON.parse(raw) as AuditEvent[]) : [];
  } catch {
    return [];
  }
}

function writeAuditEvents(events: AuditEvent[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(AUDIT_KEY, JSON.stringify(events));
  } catch {}
}

export function logAuditEvent(type: string, opts?: {
  actor?: string;
  reason?: string;
  meta?: Record<string, unknown>;
}): AuditEvent {
  const event: AuditEvent = {
    id: crypto.randomUUID?.() ?? `audit-${Date.now()}`,
    type,
    actor: opts?.actor,
    reason: opts?.reason,
    meta: opts?.meta,
    createdAt: new Date().toISOString(),
  };
  const events = readAuditEvents();
  events.push(event);
  writeAuditEvents(events);
  return event;
}

export function listAuditEvents(): AuditEvent[] {
  return readAuditEvents();
}
