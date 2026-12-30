import { useEffect, useState, useCallback } from "react";
import type { Site } from "../../types/domain";
import { renderQrDataUrl, generateGateCode, makePayload } from "../../lib/qr";
import { updateSite } from "../../storage/repositories/sites";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export function QrView({ site, onBack, onUpdate }: { site: Site; onBack: () => void; onUpdate: (updated: Site) => void }) {
  const [qrUrl, setQrUrl] = useState<string>("");
  const [currentSite, setCurrentSite] = useState<Site>(site);

  useEffect(() => {
    renderQrDataUrl(currentSite.gateQrPayload).then(setQrUrl);
  }, [currentSite.gateQrPayload]);

  const handleRegenerate = async () => {
    if (!confirm("WARNING: Regenerating the QR code creates a new gate code and invalidates older printed signs. Continue?")) {
      return;
    }
    const newCode = generateGateCode();
    const newPayload = makePayload(newCode);
    const updated = await updateSite(currentSite.id, {
      gateCode: newCode,
      gateQrPayload: newPayload,
    });
    if (updated) {
      setCurrentSite(updated);
      onUpdate(updated);
    }
  };

  /** Render the QR data URL onto a canvas and return a crisp PNG data URL. */
  const renderQrToPng = useCallback(async (): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || 512;
        canvas.height = img.naturalHeight || 512;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas context unavailable"));
          return;
        }
        const qrSize = Math.min(canvas.width, canvas.height) * 0.8;
        const qrX = Math.round((canvas.width - qrSize) / 2);
        const qrY = Math.round((canvas.height - qrSize) / 2);
        ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = reject;
      img.src = qrUrl;
    });
  }, [qrUrl]);

  const shareNativePng = useCallback(
    async (pngDataUrl: string) => {
      const fileName = `Zamu-${currentSite.gateCode}.png`;
      const base64Data = pngDataUrl.split(",")[1];
      // Write to Documents directory for reliable access across apps
      await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Documents,
      });
      const uri = await Filesystem.getUri({
        path: fileName,
        directory: Directory.Documents,
      });
      await Share.share({
        title: `Gate QR - ${currentSite.name}`,
        text: `Gate QR code for ${currentSite.name}`,
        url: uri.uri,
        dialogTitle: "Share Gate QR",
      });
    },
    [currentSite],
  );

  const handleShare = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const png = await renderQrToPng();
        await shareNativePng(png);
        return;
      } catch (err) {
        console.warn("Capacitor share failed, falling back to print:", err);
      }
    }

    // Web fallback: open a print-only sheet
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Gate QR - ${currentSite.name}</title>
          <style>
            body { font-family: sans-serif; text-align: center; padding: 40px; }
            .card { border: 4px solid #08233f; padding: 40px; max-width: 500px; margin: 0 auto; border-radius: 16px; background: white; }
            h1 { color: #08233f; margin-bottom: 5px; font-size: 28px; }
            .client { font-size: 18px; color: #475569; margin-bottom: 20px; font-weight: bold; }
            .qr { width: 320px; height: 320px; margin: 20px auto; }
            .code { font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 2px; color: #08233f; margin: 15px 0; }
            .instructions { font-size: 14px; color: #334155; margin-top: 20px; line-height: 1.4; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>${currentSite.name}</h1>
            <div class="client">${currentSite.clientName} (${currentSite.areaZone})</div>
            <img class="qr" src="${qrUrl}" alt="Gate QR" />
            <div class="code">${currentSite.gateCode}</div>
            <div class="instructions">
              <strong>Zamu · by QuarterGuard</strong><br/>
              Scan this QR code using the mobile app at each check-in interval.<br/>
              If camera scanning fails, enter code <code>${currentSite.gateCode}</code> manually.
            </div>
          </div>
          <script>
            window.onload = function() { window.print(); }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleSave = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const png = await renderQrToPng();
        const fileName = `Zamu-${currentSite.gateCode}.png`;
        const base64Data = png.split(",")[1];
        // Write to Documents directory for reliable access
        await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Documents,
        });
        // Trigger platform share or browser download
        if (Capacitor.isNativePlatform()) {
          const uri = await Filesystem.getUri({
            path: fileName,
            directory: Directory.Documents,
          });
          await Share.share({
            title: `Gate QR - ${currentSite.name}`,
            text: `Gate QR code for ${currentSite.name}`,
            url: uri.uri,
            dialogTitle: "Share Gate QR",
          });
        } else {
          // Web fallback: download PNG
          const a = document.createElement("a");
          a.href = qrUrl;
          a.download = fileName;
          a.click();
        }
        alert("QR saved to device.");
        return;
      } catch (err) {
        console.warn("Save failed:", err);
        // Web fallback: download PNG
        const a = document.createElement("a");
        a.href = qrUrl;
        a.download = `Zamu-${currentSite.gateCode}.png`;
        a.click();
        alert("Could not save QR to device.");
      }
    }

    // Web fallback: download PNG
    const a = document.createElement("a");
    a.href = qrUrl;
    a.download = `Zamu-${currentSite.gateCode}.png`;
    a.click();
  };

  return (
    <div className="max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      {/* Always-visible top bar (Share / Save hidden only when printing) */}
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="text-sm font-medium text-slate-600 hover:text-navy-950">
          ← Back to Sites & Gate QRs
        </button>
        <div className="flex gap-2">
          <button
            onClick={handleShare}
            className="print:hidden rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-navy-900 min-h-[48px]"
          >
            Share QR
          </button>
          <button
            onClick={handleSave}
            className="print:hidden rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 min-h-[48px]"
          >
            Save PNG
          </button>
        </div>
      </div>

      <button
        onClick={handleRegenerate}
        className="w-full rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-200 min-h-[48px]"
      >
        Regenerate QR
      </button>

      <div className="text-center">
        <h2 className="text-xl font-bold text-navy-950">{currentSite.name}</h2>
        <p className="text-sm text-slate-600">{currentSite.clientName} • {currentSite.areaZone}</p>
        <p className="text-xs text-slate-500 mt-1">Check-in interval: {currentSite.checkInIntervalMinutes} mins</p>
      </div>

      {qrUrl && (
        <div className="flex justify-center p-4 bg-slate-50 rounded-xl border border-slate-100">
          <img src={qrUrl} alt="Gate QR" className="w-64 h-64" />
        </div>
      )}

      <div className="text-center">
        <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Gate Code</p>
        <p className="font-mono text-2xl font-bold text-navy-950 tracking-widest mt-1">{currentSite.gateCode}</p>
      </div>
    </div>
  );
}
