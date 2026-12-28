/**
 * Digital Occurrence Book (OB) repository (V4.3.0).
 * Append-only per site with SHA-256 hash chaining.
 */

import { createId, nowIso } from "../../lib/id";
import { computeObEntryHash, formatObNumber, OB_GENESIS_PREV_HASH } from "../../lib/occurrenceBook";
import type { OccurrenceBookEntry, OccurrenceBookInput } from "../../types/domain";
import { getDatabase } from "../db";

export async function listObEntries(siteId?: string): Promise<OccurrenceBookEntry[]> {
  const db = await getDatabase();
  const rows = siteId
    ? await db.occurrenceBookEntries.where("siteId").equals(siteId).toArray()
    : await db.occurrenceBookEntries.toArray();
  return rows.sort((a, b) => {
    const t = a.occurredAtUtc.localeCompare(b.occurredAtUtc);
    if (t !== 0) return t;
    return a.obNumber.localeCompare(b.obNumber);
  });
}

export async function createObEntry(input: OccurrenceBookInput): Promise<OccurrenceBookEntry> {
  if (!input.siteId) throw new Error("Site is required for an OB entry.");
  if (!input.summary.trim()) throw new Error("Summary is required for an OB entry.");

  const db = await getDatabase();
  const existing = await listObEntries(input.siteId);
  const occurredAtUtc = input.occurredAtUtc ?? nowIso();
  const dateKey = occurredAtUtc.slice(0, 10);

  const countForDay = existing.filter((e) => e.occurredAtUtc.slice(0, 10) === dateKey).length;
  const obNumber = formatObNumber(occurredAtUtc, countForDay + 1);
  const prevEntryHash = existing.length > 0 ? existing[existing.length - 1].entryHash : OB_GENESIS_PREV_HASH;
  const id = createId();
  const summary = input.summary.trim();

  const entryHash = await computeObEntryHash({
    id,
    siteId: input.siteId,
    obNumber,
    entryType: input.entryType,
    recordedById: input.recordedById,
    recordedByName: input.recordedByName,
    summary,
    prevEntryHash,
    occurredAtUtc,
  });

  const entry: OccurrenceBookEntry = {
    id,
    siteId: input.siteId,
    obNumber,
    entryType: input.entryType,
    recordedById: input.recordedById,
    recordedByName: input.recordedByName,
    summary,
    entryHash,
    prevEntryHash,
    occurredAtUtc,
    syncedAtUtc: null,
  };

  await db.occurrenceBookEntries.add(entry);
  return entry;
}
