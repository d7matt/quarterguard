import { useEffect, useState } from "react";
import { listMissedChecks, type WelfareEvent } from "../../lib/welfare";
import { listGuards } from "../../storage/repositories/guards";
import { listSites } from "../../storage/dataService";

/** Red card listing missed welfare checks. Hidden when there are none. */
export function WelfareAlertsCard() {
  const [alerts, setAlerts] = useState<WelfareEvent[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const load = async () => {
      const [missed, guards, sites] = await Promise.all([listMissedChecks(), listGuards(), listSites()]);
      setNames(Object.fromEntries([...guards, ...sites].map((x) => [x.id, x.name])));
      setAlerts(missed);
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, []);

  if (!alerts.length) return null;
  return (
    <div role="alert" className="bg-red-100 border-2 border-red-500 rounded-2xl p-4">
      <h3 className="font-bold text-red-900">⚠️ Missed welfare checks ({alerts.length})</h3>
      {alerts.map((a) => (
        <p key={a.id} className="text-sm text-red-900">
          {names[a.guardId] ?? "Unknown guard"} • {(a.siteId && names[a.siteId]) || "No site"} •{" "}
          {new Date(a.occurredAtUtc).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          {!a.syncedAtUtc && " • not sent yet"}
        </p>
      ))}
    </div>
  );
}
