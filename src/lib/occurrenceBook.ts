/**
 * Pure Digital Occurrence Book (OB) hash-chain helpers (V4.3.0).
 */

import { sha256Hex } from "./hash";
import type { OccurrenceBookEntry } from "../types/domain";

export const OB_GENESIS_PREV_HASH = "GENESIS";

/** Normalizes ISO/Postgres timestamps (+00:00, missing ms, etc.) to canonical UTC ISO string. */
export function normalizeObTimestamp(ts: string): string {
  const parsed = new Date(ts);
  return Number.isNaN(parsed.getTime()) ? ts : parsed.toISOString();
}

/** Formats an OB number like OB-20261228-001. */
export function formatObNumber(occurredAtUtc: string, sequenceForDay: number): string {
  const datePart = normalizeObTimestamp(occurredAtUtc).slice(0, 10).replace(/-/g, "");
  return `OB-${datePart}-${String(sequenceForDay).padStart(3, "0")}`;
}

/** Computes the deterministic SHA-256 hash for a single OB entry. */
export function computeObEntryHash(fields: {
  id: string;
  siteId: string;
  obNumber: string;
  entryType: string;
  recordedById: string;
  recordedByName: string;
  summary: string;
  prevEntryHash: string;
  occurredAtUtc: string;
}): Promise<string> {
  const payload = [
    "zamu-ob-v1",
    fields.id,
    fields.siteId,
    fields.obNumber,
    fields.entryType,
    fields.recordedById,
    fields.recordedByName,
    fields.summary,
    fields.prevEntryHash,
    normalizeObTimestamp(fields.occurredAtUtc),
  ].join("|");
  return sha256Hex(payload);
}

export interface ObChainVerification {
  intact: boolean;
  checkedCount: number;
  brokenEntryId?: string;
  reason?: string;
}

/**
 * Verifies the SHA-256 hash chain for a site's OB entries.
 * Supports normalized timestamps (+00:00 vs .000Z) and multi-device
 * per-device/site chains that may independently start from GENESIS or branch
 * from a previously synced entry hash.
 */
export async function verifyObChain(entries: OccurrenceBookEntry[]): Promise<ObChainVerification> {
  if (entries.length === 0) {
    return { intact: true, checkedCount: 0 };
  }

  const ordered = [...entries].sort((a, b) => {
    const t = normalizeObTimestamp(a.occurredAtUtc).localeCompare(normalizeObTimestamp(b.occurredAtUtc));
    if (t !== 0) return t;
    const n = a.obNumber.localeCompare(b.obNumber);
    if (n !== 0) return n;
    return a.id.localeCompare(b.id);
  });

  const knownHashes = new Set<string>([OB_GENESIS_PREV_HASH]);

  for (const entry of ordered) {
    if (!knownHashes.has(entry.prevEntryHash)) {
      return {
        intact: false,
        checkedCount: ordered.length,
        brokenEntryId: entry.id,
        reason: `Broken chain link at ${entry.obNumber} (previous hash mismatch).`,
      };
    }

    const expectedHash = await computeObEntryHash({
      id: entry.id,
      siteId: entry.siteId,
      obNumber: entry.obNumber,
      entryType: entry.entryType,
      recordedById: entry.recordedById,
      recordedByName: entry.recordedByName,
      summary: entry.summary,
      prevEntryHash: entry.prevEntryHash,
      occurredAtUtc: entry.occurredAtUtc,
    });

    if (entry.entryHash !== expectedHash) {
      return {
        intact: false,
        checkedCount: ordered.length,
        brokenEntryId: entry.id,
        reason: `Tampered content detected at ${entry.obNumber} (entry hash mismatch).`,
      };
    }

    knownHashes.add(entry.entryHash);
  }

  return { intact: true, checkedCount: ordered.length };
}
