/**
 * Multi-Phone Merge (Wave 2 item 1).
 *
 * Manager imports 1+ shift files in per-file transactions, verifying:
 *   - pinned device key matches import
 *   - manifestSha256 integrity
 *   - ECDSA signature
 *   - event hashes
 *   - sequence continuity
 *
 * Flags: CHAIN_BROKEN, HISTORY_REWRITTEN, BAD_GENESIS, EVENT_ALTERED,
 *        BAD_SIGNATURE, MANIFEST_ALTERED
 *
 * Quarantines rejected files with reasons; deduplicates by eventId;
 * flags sequence GAPs; recomputes geofence distance against Manager's site revision.
 */

import type { PatrolEvent, Site } from "../types/domain";
import { sha256Hex } from "./hash";
import {
  verifyManifestIntegrity,
  verifyShiftSignature,
  type ShiftExportFile,
} from "./shiftExport";

export type MergeFlag =
  | "CHAIN_BROKEN"
  | "HISTORY_REWRITTEN"
  | "BAD_GENESIS"
  | "EVENT_ALTERED"
  | "BAD_SIGNATURE"
  | "MANIFEST_ALTERED";

export interface FileMergeResult {
  fileName: string;
  accepted: boolean;
  eventsAdded: number;
  eventsSkipped: number;
  flags: MergeFlag[];
  reasons: string[];
  quarantineReason?: string;
}

export interface MergeSummary {
  totalFiles: number;
  acceptedFiles: number;
  rejectedFiles: number;
  totalEventsAdded: number;
  totalEventsSkipped: number;
  allFlags: MergeFlag[];
  sequenceGaps: number[];
  results: FileMergeResult[];
}

/** Verify that all eventHash values in a file are internally consistent. */
export async function verifyEventHashes(
  events: PatrolEvent[],
): Promise<{ ok: boolean; alteredEventIds: string[] }> {
  const altered: string[] = [];
  for (const event of events) {
    // Recompute expected hash using the same fixed-order array as hash.ts eventHashOf
    const fields = [
      event.eventId,
      event.kind,
      event.voidsEventId ?? "",
      event.companyId,
      event.deviceId,
      event.sequenceNumber,
      event.prevEventHash,
      event.siteId,
      event.siteRevision,
      event.scannedById,
      event.guardOnPostId ?? "",
      event.deviceTimestampUtc,
      event.gpsTimestampUtc ?? "",
      event.monotonicBootMs,
      event.bootCount,
      event.lat ?? "",
      event.lng ?? "",
      event.accuracyMeters ?? "",
      event.distanceFromSiteMeters ?? "",
      event.verificationStatus,
      event.status,
      event.notes,
      event.inspection?.guardStatus ?? "",
      event.inspection?.uniformAndNameTagOk ?? "",
      event.inspection?.obSigned ?? "",
      event.inspection?.weaponChecked ?? "",
      event.inspection?.weaponSerialMatched ?? "",
      event.inspection?.countedRounds ?? "",
      event.inspection?.weaponCondition ?? "",
      event.inspection?.incomingGuardId ?? "",
      event.inspection?.outgoingGuardId ?? "",
      event.inspection?.photoEvidenceDataUrl ?? "",
    ];
    const expectedHash = await sha256Hex(
      fields.map((f) => (f === null || f === undefined ? "" : String(f))).join("|"),
    );
    if (expectedHash !== event.eventHash) {
      altered.push(event.eventId);
    }
  }
  return { ok: altered.length === 0, alteredEventIds: altered };
}

/** Recompute geofence distance against the Manager's site revision. */
export function recomputeGeofenceDistance(
  event: PatrolEvent,
  site: Site | null,
): { distanceFromSiteMeters: number | null; updated: boolean } {
  if (!site || event.lat === null || event.lng === null) {
    return { distanceFromSiteMeters: null, updated: false };
  }
  const siteLat = site.lat;
  const siteLng = site.lng;
  if (siteLat === undefined || siteLng === undefined) {
    return { distanceFromSiteMeters: null, updated: false };
  }

  // Haversine
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const phi1 = toRad(siteLat);
  const phi2 = toRad(event.lat);
  const dPhi = toRad(event.lat - siteLat);
  const dLambda = toRad(event.lng - siteLng);
  const h =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  const distanceM = 2 * R * Math.asin(Math.sqrt(h));

  const alreadySame = event.distanceFromSiteMeters !== null
    && Math.abs(event.distanceFromSiteMeters - distanceM) < 0.01;

  return {
    distanceFromSiteMeters: distanceM,
    updated: !alreadySame,
  };
}

/**
 * Merge one or more shift export files.
 *
 * @param files - array of { fileName, parsed ShiftExportFile }
 * @param pinnedPublicKeys - map of deviceId -> publicKeyB64 (from Manager's pinned list)
 * @param allKnownEvents - all PatrolEvents already in the Manager's DB (for sequence continuity)
 * @param sites - map of siteId -> Site (for geofence recompute)
 * @param genesisHashForDevice - function(deviceId) -> genesis hash string
 */
export async function mergeShiftFiles(
  files: Array<{ fileName: string; data: ShiftExportFile }>,
  pinnedPublicKeys: Map<string, string>,
  allKnownEvents: PatrolEvent[],
  sites: Map<string, Site>,
  genesisHashForDevice: (deviceId: string) => Promise<string>,
): Promise<MergeSummary> {
  const results: FileMergeResult[] = [];
  let totalEventsAdded = 0;
  let totalEventsSkipped = 0;
  const allFlags: MergeFlag[] = [];
  const sequenceGaps: number[] = [];

  // Track the highest sequence number seen per device across all files
  const deviceMaxSequence: Map<string, number> = new Map();
  for (const event of allKnownEvents) {
    const current = deviceMaxSequence.get(event.deviceId) ?? 0;
    if (event.sequenceNumber > current) {
      deviceMaxSequence.set(event.deviceId, event.sequenceNumber);
    }
  }

  // Track all seen eventIds for deduplication
  const seenEventIds = new Set(allKnownEvents.map((e) => e.eventId));

  for (const { fileName, data } of files) {
    const result: FileMergeResult = {
      fileName,
      accepted: false,
      eventsAdded: 0,
      eventsSkipped: 0,
      flags: [],
      reasons: [],
    };

    const { manifest, events } = data;
    const { deviceId } = manifest;

    // --- Step 1: Verify pinned device key ---
    const pinnedKey = pinnedPublicKeys.get(deviceId);
    if (!pinnedKey) {
      result.quarantineReason = "Device key not pinned by Manager.";
      result.flags.push("BAD_SIGNATURE");
      result.reasons.push("Device key not pinned by Manager.");
      results.push(result);
      allFlags.push("BAD_SIGNATURE");
      continue;
    }

    // --- Step 2: Verify manifest integrity (manifestSha256) ---
    const manifestOk = await verifyManifestIntegrity(data);
    if (!manifestOk) {
      result.quarantineReason = "Manifest tampered (manifestSha256 mismatch).";
      result.flags.push("MANIFEST_ALTERED");
      result.reasons.push("manifestSha256 does not match recomputed manifest hash.");
      results.push(result);
      allFlags.push("MANIFEST_ALTERED");
      continue;
    }

    // --- Step 3: Verify ECDSA signature ---
    const sigOk = await verifyShiftSignature(data, pinnedKey);
    if (!sigOk) {
      result.quarantineReason = "ECDSA signature verification failed.";
      result.flags.push("BAD_SIGNATURE");
      result.reasons.push("Signature over manifestSha256 failed verification.");
      results.push(result);
      allFlags.push("BAD_SIGNATURE");
      continue;
    }

    // --- Step 4: Verify event hashes ---
    const hashCheck = await verifyEventHashes(events);
    if (!hashCheck.ok) {
      result.quarantineReason = "One or more events altered (eventHash mismatch).";
      result.flags.push("EVENT_ALTERED");
      result.reasons.push(
        `Events altered: ${hashCheck.alteredEventIds.join(", ")}`,
      );
      results.push(result);
      allFlags.push("EVENT_ALTERED");
      continue;
    }

    // --- Step 5: Sequence continuity ---
    const genesis = await genesisHashForDevice(deviceId);
    const sortedEvents = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
    const newlyAddedEvents: PatrolEvent[] = [];

    if (sortedEvents.length > 0) {
      const firstEvent = sortedEvents[0];
      const maxSeq = deviceMaxSequence.get(deviceId) ?? 0;

      if (maxSeq === 0) {
        // First file for this device — prevEventHash must equal genesis hash
        if (firstEvent.prevEventHash !== genesis) {
          result.quarantineReason = "First event's prevEventHash does not match device genesis hash.";
          result.flags.push("BAD_GENESIS");
          result.reasons.push(
            `First event prevEventHash != genesis hash for device ${deviceId}.`,
          );
          results.push(result);
          allFlags.push("BAD_GENESIS");
          continue;
        }
      }

      // Check sequence continuity within file
      let prevSeq = maxSeq;
      let chainBroken = false;
      let historyRewritten = false;

      for (const event of sortedEvents) {
        // Duplicate detection first — skip already-seen events.
        if (seenEventIds.has(event.eventId)) {
          result.eventsSkipped += 1;
          continue;
        }
        if (event.sequenceNumber <= prevSeq) {
          historyRewritten = true;
          result.flags.push("HISTORY_REWRITTEN");
          result.reasons.push(
            `Sequence number ${event.sequenceNumber} not greater than previous ${prevSeq}.`,
          );
        }
        if (event.sequenceNumber !== prevSeq + 1 && prevSeq > 0) {
          sequenceGaps.push(event.sequenceNumber);
          result.flags.push("CHAIN_BROKEN");
          result.reasons.push(
            `Sequence gap: expected ${prevSeq + 1}, got ${event.sequenceNumber}.`,
          );
          chainBroken = true;
        }
        prevSeq = event.sequenceNumber;
        seenEventIds.add(event.eventId);
        newlyAddedEvents.push(event);
        result.eventsAdded += 1;
      }

      if (historyRewritten) {
        allFlags.push("HISTORY_REWRITTEN");
        result.quarantineReason = "Sequence history rewritten (non-monotonic sequence numbers).";
        result.flags.push("HISTORY_REWRITTEN");
        results.push(result);
        continue;
      }
      if (chainBroken) {
        allFlags.push("CHAIN_BROKEN");
        result.quarantineReason = "Chain broken (sequence gap detected).";
        results.push(result);
        continue;
      }

      deviceMaxSequence.set(deviceId, prevSeq);
    }

    // --- Step 6: Recompute geofence distances against Manager's site revision ---
    for (const event of newlyAddedEvents) {
      const site = sites.get(event.siteId) ?? null;
      const { distanceFromSiteMeters, updated } = recomputeGeofenceDistance(event, site);
      if (updated && distanceFromSiteMeters !== null) {
        event.distanceFromSiteMeters = distanceFromSiteMeters;
      }
    }

    result.accepted = true;
    totalEventsAdded += result.eventsAdded;
    totalEventsSkipped += result.eventsSkipped;
    results.push(result);
  }

  return {
    totalFiles: files.length,
    acceptedFiles: results.filter((r) => r.accepted).length,
    rejectedFiles: results.filter((r) => !r.accepted).length,
    totalEventsAdded,
    totalEventsSkipped,
    allFlags: [...new Set(allFlags)],
    sequenceGaps: [...new Set(sequenceGaps)].sort((a, b) => a - b),
    results,
  };
}
