import { useEffect, useState } from "react";
import type { Site, CheckInLog } from "../../types/domain";
import { listSites } from "../../storage/repositories/sites";
import { listLogs } from "../../storage/repositories/logs";

export function SiteList({
  onSelectSite,
  onEditSite,
  onAddSite,
}: {
  onSelectSite: (site: Site) => void;
  onEditSite: (site: Site) => void;
  onAddSite: () => void;
}) {
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    async function load() {
      const [allSites, allLogs] = await Promise.all([listSites(), listLogs()]);
      setSites(allSites);
      setLogs(allLogs);
    }
    load();
  }, []);

  const getLastCheckIn = (siteId: string) => {
    const siteLogs = logs
      .filter((l) => l.siteId === siteId)
      .sort((a, b) => new Date(b.timestampUtc).getTime() - new Date(a.timestampUtc).getTime());
    return siteLogs[0];
  };

  const filteredSites = sites.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.clientName.toLowerCase().includes(search.toLowerCase()) ||
      s.areaZone.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="Search sites or clients..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm shadow-sm focus:border-emerald-600 focus:outline-none"
        />
        <button
          onClick={onAddSite}
          className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          + Add Site
        </button>
      </div>

      <div className="space-y-3">
        {filteredSites.map((site) => {
          const lastCheckIn = getLastCheckIn(site.id);
          return (
            <div
              key={site.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300"
            >
              <div
                className="flex-1 cursor-pointer pr-4"
                onClick={() => onSelectSite(site)}
              >
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-navy-950">{site.name}</h3>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                      site.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {site.active ? "Active" : "Inactive"}
                  </span>
                </div>
                <p className="text-sm text-slate-600">
                  {site.clientName} • <span className="font-medium">{site.areaZone}</span> • every {site.checkInIntervalMinutes}m
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {lastCheckIn
                    ? `Last check-in: ${new Date(lastCheckIn.timestampUtc).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })} (${lastCheckIn.status})`
                    : "No check-ins recorded yet"}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => onSelectSite(site)}
                  className="rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-navy-900"
                >
                  QR Code
                </button>
                <button
                  onClick={() => onEditSite(site)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                >
                  Edit
                </button>
              </div>
            </div>
          );
        })}
        {filteredSites.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No sites found matching your search.
          </div>
        )}
      </div>
    </div>
  );
}
