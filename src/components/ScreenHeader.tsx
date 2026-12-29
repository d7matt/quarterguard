import { useEffect, useState } from "react";
import { brand } from "../brand";
import { getSyncStatus, isOnline } from "../storage/cloudSync";

type HeaderProps = {
  title: string;
  description: string;
};

export function ScreenHeader({ title, description }: HeaderProps) {
  const [syncLabel, setSyncLabel] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      getSyncStatus()
        .then((s) => {
          if (!active) return;
          if (!isOnline() || !s.lastSyncAtUtc) {
            setSyncLabel({ text: "Offline — Not yet synced", ok: false });
          } else if (s.queued > 0) {
            setSyncLabel({ text: `${s.queued} unsent`, ok: false });
          } else {
            setSyncLabel({ text: "✓ SYNCED", ok: true });
          }
        })
        .catch(() => {
          if (active) setSyncLabel({ text: "Offline — Not yet synced", ok: false });
        });
    };
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      active = false;
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
          {brand.name} · {brand.version}
        </p>
        <div className="flex items-center gap-2">
          {syncLabel && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                syncLabel.ok
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-900 border-amber-200"
              }`}
            >
              {syncLabel.text}
            </span>
          )}
          <p className="text-xs font-medium text-slate-600">
            {brand.module.name}
          </p>
        </div>
      </div>
      <h1 className="mt-1.5 text-xl font-bold tracking-tight text-navy-950 sm:text-2xl">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{description}</p>
    </div>
  );
}