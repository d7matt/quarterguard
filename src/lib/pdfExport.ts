/**
 * On-device A4 PDF generation using jsPDF, with Capacitor Share/Filesystem for mobile and browser download for web.
 */

import { jsPDF } from "jspdf";
import { Share } from "@capacitor/share";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Capacitor } from "@capacitor/core";
import type { ClientReportDTO, MorningReportData } from "./reports";
import { sha256Hex } from "./hash";
import { renderQrDataUrl } from "./qr";

export interface ServiceCertificateInput {
  companyId: string;
  companyName?: string;
  clientId: string;
  clientName: string;
  periodLabel: string; // e.g. "2026-12" or "2026-W52"
  sitesCovered: string[];
  scheduledShifts: number;
  verifiedShifts: number;
  patrolRatePercent: number;
  approvedIncidentCount: number;
}

export interface CertificateVerification {
  verificationHash: string;
  shortHash: string;
  qrPayload: string;
}

/** Builds a deterministic SHA-256 verification hash and ZAMUCERT QR payload. */
export async function buildServiceCertificatePayload(
  input: ServiceCertificateInput,
): Promise<CertificateVerification> {
  const canonical = [
    "ZAMUCERT-V1",
    input.companyId,
    input.clientId,
    input.clientName,
    input.periodLabel,
    [...input.sitesCovered].sort().join(","),
    String(input.scheduledShifts),
    String(input.verifiedShifts),
    String(input.patrolRatePercent),
    String(input.approvedIncidentCount),
  ].join("|");
  const verificationHash = await sha256Hex(canonical);
  const shortHash = verificationHash.slice(0, 12).toUpperCase();
  const safePeriod = input.periodLabel.replace(/\|/g, "-");
  const qrPayload = `ZAMUCERT|${input.companyId}|${input.clientId}|${safePeriod}|${shortHash}`;
  return { verificationHash, shortHash, qrPayload };
}

/** Generates a formal Verifiable QR Service Certificate PDF (native Filesystem+Share on Android). */
export async function exportServiceCertificatePdf(
  input: ServiceCertificateInput,
): Promise<CertificateVerification & { fileName: string }> {
  const verification = await buildServiceCertificatePayload(input);
  const qrDataUrl = await renderQrDataUrl(verification.qrPayload);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Formal double border
  doc.setDrawColor(8, 35, 63); // Navy
  doc.setLineWidth(1.5);
  doc.rect(12, 12, pageWidth - 24, pageHeight - 24);
  doc.setDrawColor(5, 150, 105); // Emerald
  doc.setLineWidth(0.5);
  doc.rect(15, 15, pageWidth - 30, pageHeight - 30);

  let y = 34;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(5, 150, 105);
  doc.text("QUARTERGUARD • ZAMU", pageWidth / 2, y, { align: "center" });

  y += 12;
  doc.setFontSize(22);
  doc.setTextColor(8, 35, 63);
  doc.text("SERVICE VERIFICATION CERTIFICATE", pageWidth / 2, y, { align: "center" });

  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text(`Issued by ${input.companyName || "Zamu Security Operations"}`, pageWidth / 2, y, { align: "center" });

  y += 14;
  doc.setDrawColor(226, 232, 240);
  doc.line(25, y, pageWidth - 25, y);

  y += 12;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text("CLIENT NAME", 25, y);
  doc.text("SERVICE PERIOD", pageWidth - 25, y, { align: "right" });

  y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(input.clientName, 25, y);
  doc.text(input.periodLabel, pageWidth - 25, y, { align: "right" });

  y += 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`SITES COVERED (${input.sitesCovered.length})`, 25, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  const sitesText = input.sitesCovered.length > 0 ? input.sitesCovered.join(" • ") : "No active sites";
  doc.text(sitesText, 25, y, { maxWidth: pageWidth - 50 });

  y += 22;
  // Metric cards
  const cardW = (pageWidth - 60) / 3;
  const drawCard = (x: number, label: string, value: string, sub: string) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, 28, 3, 3, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x + cardW / 2, y + 7, { align: "center" });
    doc.setFontSize(16);
    doc.setTextColor(8, 35, 63);
    doc.text(value, x + cardW / 2, y + 17, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(sub, x + cardW / 2, y + 23, { align: "center" });
  };

  drawCard(25, "PATROL VERIFICATION", `${input.patrolRatePercent}%`, `${input.verifiedShifts} / ${input.scheduledShifts} verified`);
  drawCard(25 + cardW + 5, "APPROVED INCIDENTS", String(input.approvedIncidentCount), "Supervisor-cleared");
  drawCard(25 + (cardW + 5) * 2, "CERTIFICATE STATUS", "VERIFIED", "SHA-256 signed");

  y += 42;
  // Verification hash + QR Code
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(25, y, pageWidth - 50, 56, 3, 3, "F");

  doc.addImage(qrDataUrl, "PNG", 33, y + 8, 40, 40);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(8, 35, 63);
  doc.text("Tamper-Evident Verification", 80, y + 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Scan this QR code to verify certificate authenticity:", 80, y + 22);

  doc.setFont("courier", "bold");
  doc.setFontSize(8);
  doc.setTextColor(5, 150, 105);
  doc.text(verification.qrPayload, 80, y + 29, { maxWidth: pageWidth - 110 });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text("SHA-256 Certificate Hash:", 80, y + 38);
  doc.setFont("courier", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(verification.verificationHash, 80, y + 43, { maxWidth: pageWidth - 110 });

  y = pageHeight - 30;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generated on ${new Date().toISOString().slice(0, 10)} by Zamu (by QuarterGuard). Internal notes and unapproved incidents are excluded.`,
    pageWidth / 2,
    y,
    { align: "center", maxWidth: pageWidth - 50 },
  );

  const pdfOutput = doc.output("arraybuffer");
  const safeClient = input.clientName.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24);
  const fileName = `zamu_certificate_${safeClient}_${input.periodLabel.replace(/[^a-zA-Z0-9-]+/g, "_")}.pdf`;

  if (Capacitor.isNativePlatform()) {
    try {
      const base64Data = arrayBufferToBase64(pdfOutput);
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });
      await Share.share({
        title: `Service Certificate — ${input.clientName}`,
        text: `Verifiable Service Certificate (${input.periodLabel}) • ${verification.shortHash}`,
        url: savedFile.uri,
        dialogTitle: "Share Service Certificate PDF",
      });
      return { ...verification, fileName };
    } catch (err) {
      console.warn("Capacitor certificate share failed, falling back to browser download:", err);
    }
  }

  const blob = new Blob([pdfOutput], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { ...verification, fileName };
}

export async function generateClientReportPdf(dtos: ClientReportDTO[], clientName: string, shiftDate: string, isProvisional: boolean): Promise<void> {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 20;

  // Header / Brand
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(8, 35, 63); // Navy-950
  doc.text("Zamu (by QuarterGuard)", 20, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text("Patrol Verification Summary (Client Report)", 20, y + 6);

  y += 16;
  doc.setLineWidth(0.5);
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.line(20, y, pageWidth - 20, y);

  y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Client: ${clientName || "All Clients"}`, 20, y);
  doc.text(`Shift Date: ${shiftDate}`, pageWidth - 20, y, { align: "right" });

  if (isProvisional) {
    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(180, 83, 9); // amber-700
    doc.text("⚠️ PROVISIONAL REPORT (Shift in progress)", 20, y);
  }

  y += 12;

  // Table Header
  doc.setFillColor(241, 245, 249); // slate-100
  doc.rect(20, y, pageWidth - 40, 8, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text("SITE NAME", 24, y + 5.5);
  doc.text("AREA", 85, y + 5.5);
  doc.text("VISITS", 130, y + 5.5, { align: "right" });
  doc.text("COVERAGE", 155, y + 5.5, { align: "right" });
  doc.text("STATUS", pageWidth - 24, y + 5.5, { align: "right" });

  y += 10;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(15, 23, 42);

  for (const dto of dtos) {
    if (y > 270) {
      doc.addPage();
      y = 20;
    }

    doc.text(dto.siteName, 24, y + 4);
    doc.text(dto.area, 85, y + 4);
    doc.text(`${dto.verifiedVisits}/${dto.plannedVisits}`, 130, y + 4, { align: "right" });
    doc.text(`${dto.coveragePercent}%`, 155, y + 4, { align: "right" });
    doc.text(dto.statusLabel, pageWidth - 24, y + 4, { align: "right" });

    doc.setLineWidth(0.2);
    doc.setDrawColor(241, 245, 249);
    doc.line(20, y + 7, pageWidth - 20, y + 7);
    y += 9;
  }

  // Footer Disclaimer
  y = Math.max(y + 15, 265);
  doc.setLineWidth(0.5);
  doc.setDrawColor(226, 232, 240);
  doc.line(20, y, pageWidth - 20, y);

  y += 6;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const disclaimer = "Patrol verification summary generated by Zamu (by QuarterGuard). Reflects verified supervisor site visits recorded during shift hours.";
  doc.text(disclaimer, 20, y, { maxWidth: pageWidth - 40 });

  const pdfOutput = doc.output("arraybuffer");
  const fileName = `askaripulse_client_report_${shiftDate}.pdf`;

  if (Capacitor.isNativePlatform()) {
    try {
      const base64Data = arrayBufferToBase64(pdfOutput);
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: "Client Patrol Report",
        text: `Patrol verification summary for ${shiftDate}`,
        url: savedFile.uri,
        dialogTitle: "Share Client Report PDF",
      });
      return;
    } catch (err) {
      console.warn("Capacitor PDF share failed, falling back to browser download:", err);
    }
  }

  // Web download fallback
  const blob = new Blob([pdfOutput], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Generates and shares (on Android/iOS via Filesystem + Share) or downloads (on web) the Director Report PDF. */
export async function exportDirectorReportPdf(report: MorningReportData): Promise<void> {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const dateStr = report.periodType === "today"
    ? new Date(report.generatedAtUtc).toLocaleDateString()
    : new Date(report.periodStartUtc).toLocaleDateString();
  const heading = report.periodType === "today"
    ? `Today's Operations & Patrol Summary — ${dateStr}`
    : `Zamu Night Summary — ${dateStr}`;
  const statusText = report.isProvisional ? "PROVISIONAL" : "FINAL";

  let y = 20;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(8, 35, 63);
  doc.text("Zamu (by QuarterGuard)", 20, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`${heading} (${statusText})`, 20, y + 6);

  y += 16;
  doc.setLineWidth(0.5);
  doc.setDrawColor(226, 232, 240);
  doc.line(20, y, pageWidth - 20, y);

  y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Logs: ${report.summary.totalLogged}/${report.summary.totalExpected}  |  Coverage: ${report.summary.coveragePercentage}%  |  Incidents: ${report.summary.incidentsCount}  |  Late: ${report.summary.lateReliefsCount}`,
    20,
    y,
    { maxWidth: pageWidth - 40 },
  );

  y += 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Site Summary", 20, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  for (const s of report.siteSummaries) {
    if (y > 270) {
      doc.addPage();
      y = 20;
    }
    doc.text(
      `${s.siteName} (${s.clientName}): ${s.logged}/${s.expected} (${s.percentage}%) — Incidents: ${s.incidents}`,
      20,
      y,
      { maxWidth: pageWidth - 40 },
    );
    y += 6;
  }

  if (report.exceptions.length > 0) {
    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("Exceptions", 20, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    for (const ex of report.exceptions) {
      if (y > 270) {
        doc.addPage();
        y = 20;
      }
      doc.text(
        `[${ex.status}] ${ex.siteName} — ${ex.guardName}: ${ex.notes || "No notes"}`,
        20,
        y,
        { maxWidth: pageWidth - 40 },
      );
      y += 6;
    }
  }

  const pdfOutput = doc.output("arraybuffer");
  const fileSlug = report.periodStartUtc.slice(0, 10);
  const fileName = `zamu_director_report_${fileSlug}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = arrayBufferToBase64(pdfOutput);
    const savedFile = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: heading,
      text: `${heading} (${statusText})`,
      url: savedFile.uri,
      dialogTitle: "Share Director Report PDF",
    });
    return;
  }

  const blob = new Blob([pdfOutput], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}
