import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import type { Guard, PayStatement } from "../types/domain";

export type MobileMoneyNetwork = "MTN" | "AIRTEL" | "INVALID_OR_MISSING";

export interface DisbursementRow {
  guardId: string;
  msisdn: string;
  amountUgx: number;
  beneficiaryName: string;
  forceNumber: string;
  paymentReference: string;
  network: Exclude<MobileMoneyNetwork, "INVALID_OR_MISSING">;
}

export interface FlaggedDisbursementGuard {
  guardId: string;
  beneficiaryName: string;
  forceNumber: string;
  amountUgx: number;
  rawPhone: string;
  reason: string;
}

export interface DisbursementBatchResult {
  monthKey: string;
  mtnRows: DisbursementRow[];
  airtelRows: DisbursementRow[];
  flaggedGuards: FlaggedDisbursementGuard[];
  mtnTotalUgx: number;
  airtelTotalUgx: number;
  mtnCsv: string;
  airtelCsv: string;
}

export interface DisbursementBatchOptions {
  acknowledgedOnly?: boolean;
}

const CSV_HEADER = "MSISDN,Amount_UGX,Beneficiary_Name,Force_Number,Payment_Reference";

const MTN_PREFIXES = ["25677", "25678", "25676"];
const AIRTEL_PREFIXES = ["25670", "25675", "25674"];

/**
 * Normalize a Ugandan mobile phone number into 12-digit MSISDN format: 2567XXXXXXXX.
 * Returns null if the input does not match a valid Ugandan mobile number.
 */
export function normalizeUgandaMsisdn(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s\-()+]/g, "");
  if (/^2567\d{8}$/.test(digits)) return digits;
  if (/^07\d{8}$/.test(digits)) return `256${digits.slice(1)}`;
  if (/^7\d{8}$/.test(digits)) return `256${digits}`;
  return null;
}

/**
 * Classify a normalized Ugandan MSISDN into MTN, AIRTEL, or INVALID_OR_MISSING.
 */
export function classifyUgandaNetwork(msisdn: string | null): MobileMoneyNetwork {
  if (!msisdn) return "INVALID_OR_MISSING";
  if (MTN_PREFIXES.some((p) => msisdn.startsWith(p))) return "MTN";
  if (AIRTEL_PREFIXES.some((p) => msisdn.startsWith(p))) return "AIRTEL";
  return "INVALID_OR_MISSING";
}

function csvCell(value: string | number): string {
  let str = String(value);
  // Prevent spreadsheet formula injection (=, +, -, @) on string cells.
  if (typeof value === "string" && /^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(rows: DisbursementRow[]): string {
  const lines = [
    CSV_HEADER,
    ...rows.map((r) =>
      [
        r.msisdn,
        Math.round(r.amountUgx),
        r.beneficiaryName,
        r.forceNumber,
        r.paymentReference,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  return lines.join("\n");
}

function sanitizeRefPart(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12) || "PAY";
}

/**
 * Pure payout helper that groups Ugandan guard pay statements into portal-ready
 * MTN MoMo and Airtel Money bulk disbursement CSV batches.
 */
export function buildMobileMoneyDisbursementBatches(
  guards: Array<Guard & { isActive?: boolean }>,
  payStatements: PayStatement[],
  monthKey: string,
  options: DisbursementBatchOptions = {},
): DisbursementBatchResult {
  const { acknowledgedOnly = false } = options;
  const guardById = new Map(guards.map((g) => [g.id, g]));
  const normalizedMonth = monthKey.trim().toLowerCase();
  const refMonth = sanitizeRefPart(monthKey);

  const mtnRows: DisbursementRow[] = [];
  const airtelRows: DisbursementRow[] = [];
  const flaggedGuards: FlaggedDisbursementGuard[] = [];

  for (const ps of payStatements) {
    // Filter by monthKey when provided
    if (normalizedMonth) {
      const label = (ps.monthLabel ?? "").trim().toLowerCase();
      if (label !== normalizedMonth && !label.includes(normalizedMonth)) continue;
    }

    // Exclude zero or negative net payouts
    if (!Number.isFinite(ps.netPayUgx) || ps.netPayUgx <= 0) continue;

    // Optional PIN-acknowledgment filter
    if (acknowledgedOnly && !ps.acknowledgedAtUtc) continue;

    const guard = guardById.get(ps.guardId);
    if (!guard) continue;

    // Exclude inactive or offboarded guards
    if (guard.active === false || guard.isActive === false || guard.offboardedAt) continue;

    const rawPhone = (guard.personalPhone ?? guard.phone ?? "").trim();
    const msisdn = normalizeUgandaMsisdn(rawPhone);
    const network = classifyUgandaNetwork(msisdn);

    if (!msisdn || network === "INVALID_OR_MISSING") {
      flaggedGuards.push({
        guardId: guard.id,
        beneficiaryName: guard.name,
        forceNumber: guard.badgeForceId,
        amountUgx: Math.round(ps.netPayUgx),
        rawPhone,
        reason: rawPhone ? "Unrecognized or invalid Uganda prefix" : "Missing MoMo / personal phone",
      });
      continue;
    }

    const row: DisbursementRow = {
      guardId: guard.id,
      msisdn,
      amountUgx: Math.round(ps.netPayUgx),
      beneficiaryName: guard.name,
      forceNumber: guard.badgeForceId,
      paymentReference: `ZAMU-${refMonth}-${sanitizeRefPart(guard.badgeForceId || guard.id)}`,
      network,
    };

    if (network === "MTN") {
      mtnRows.push(row);
    } else {
      airtelRows.push(row);
    }
  }

  const mtnTotalUgx = mtnRows.reduce((sum, r) => sum + r.amountUgx, 0);
  const airtelTotalUgx = airtelRows.reduce((sum, r) => sum + r.amountUgx, 0);

  return {
    monthKey,
    mtnRows,
    airtelRows,
    flaggedGuards,
    mtnTotalUgx,
    airtelTotalUgx,
    mtnCsv: buildCsv(mtnRows),
    airtelCsv: buildCsv(airtelRows),
  };
}

/**
 * Export a Mobile Money disbursement CSV file natively on Android/iOS via
 * @capacitor/filesystem + @capacitor/share, or download directly on web.
 */
export async function exportMobileMoneyCsv(csv: string, fileName: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: btoa(unescape(encodeURIComponent(csv))),
        directory: Directory.Cache,
      });
      await Share.share({
        title: fileName,
        url: savedFile.uri,
        dialogTitle: "Share Bulk Payout CSV",
      });
      return;
    } catch (err) {
      console.warn("Native MoMo CSV share failed, falling back to browser download", err);
    }
  }

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
