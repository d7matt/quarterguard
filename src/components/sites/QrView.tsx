import { useEffect, useState } from "react";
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

  const handleShare = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const fileName = `AskariPulse-${currentSite.gateCode}.png`;
        // Convert data URL to base64
        const base64Data = qrUrl.split(',')[1];
        
        await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });

        const uri = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });

        await Share.share({
          title: `Gate QR - ${currentSite.name}`,
          text: `Gate QR code for ${currentSite.name}`,
          url: uri.uri,
          dialogTitle: "Share Gate QR",
        });
        return;
      } catch (err) {
        console.warn("Capacitor share failed, falling back to print:", err);
      }
    }

    // Web fallback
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
              <strong>AskariPulse Security Patrol</strong><br/>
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

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="text-sm font-medium text-slate-600 hover:text-navy-950">← Back to Sites</button>
        <button
          onClick={handleRegenerate}
          className="rounded-lg bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-200"
        >
          Regenerate QR
        </button>
      </div>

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

      <div className="flex gap-2 pt-2">
        <button onClick={handleShare} className="flex-1 rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-navy-900">
          Print / Share QR Sheet
        </button>
        <a
          href={qrUrl}
          download={`AskariPulse-${currentSite.gateCode}.png`}
          className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          Download PNG
        </a>
      </div>
    </div>
  );
}
