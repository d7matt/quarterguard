import { useState } from "react";
import { resetAll, seedSampleLogs } from "../../storage/dataService";

export function DataUtilities({ onRefresh }: { onRefresh: () => void }) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleSeedLogs = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const created = await seedSampleLogs();
      if (created === 0) {
        setMessage("Sample logs not created because logs already exist.");
      } else {
        setMessage(`Successfully created ${created} sample night logs!`);
        onRefresh();
      }
    } catch (err: any) {
      setMessage(`Error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    const confirmation = prompt(
      "WARNING: This will delete all sites, guards, and logs on this device and re-seed default demo data. Type 'RESET' to confirm:"
    );
    if (confirmation !== "RESET") {
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      await resetAll();
      window.location.reload();
    } catch (err: any) {
      setMessage(`Reset error: ${err.message}`);
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3 mt-6">
      <h3 className="text-sm font-semibold text-navy-950">Data & Demo Utilities</h3>
      {message && <p className="text-xs font-medium text-slate-700 bg-slate-50 p-2 rounded border">{message}</p>}
      <div className="flex flex-wrap gap-2">
        {import.meta.env.VITE_ENABLE_DEMO_SANDBOX === 'true' && (
          <button
            onClick={handleSeedLogs}
            disabled={loading}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            Seed Sample Night Logs (Demo)
          </button>
        )}
        <button
          onClick={handleReset}
          disabled={loading}
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-100 disabled:opacity-50"
        >
          Reset / Backup Utility
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Sample logs create a realistic night shift so the Morning Report and Dashboard can be tested immediately.
      </p>
    </div>
  );
}
