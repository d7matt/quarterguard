import { useEffect, useState } from "react";
import type { Site, CheckInLog } from "../../types/domain";
import { listSites } from "../../storage/repositories/sites";
import { listLogs } from "../../storage/repositories/logs";
import { getAuthContext } from "../../lib/auth";

type SiteListProps = {
  onSelectSite: (site: Site) => void;
  onEditSite: (site: Site) => void;
  onAddSite: () => void;
  onOpenOb?: (site: Site) => void;
  subState?: string;
  unpaidBalance?: number;
};

export function SiteList({
  onSelectSite,
  onEditSite,
  onAddSite,
  onOpenOb,
  subState,
}: SiteListProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [search, setSearch] = useState("");
  const [postTypeFilter, setPostTypeFilter] = useState<"ALL" | "ARMED" | "UNARMED">("ALL");
  const [selectedRegionId, setSelectedRegionId] = useState<string>("ALL");
  const [selectedZoneId, setSelectedZoneId] = useState<string>("ALL");

  const auth = getAuthContext();
  const role = auth?.membership?.role ?? "DIRECTOR"; // Default to DIRECTOR in local demo mode

  const isDirector = role === "DIRECTOR" || !auth;
  const isRegionalManager = role === "REGIONAL_MANAGER";
  const isGuardOrClient = role === "GUARD" || role === "CLIENT";

  // Subscription enforcement: block + Add Site when restricted/suspended
  const showAddSiteButton = () => {
    if (isGuardOrClient) return false;
    if (subState === 'RESTRICTED' || subState === 'SUSPENDED') return false;
    return true;
  };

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

  const filteredSites = sites.filter((s) => {
    const q = search.toLowerCase();
    const matchesSearch =
      s.name.toLowerCase().includes(q) ||
      s.clientName.toLowerCase().includes(q) ||
      s.areaZone.toLowerCase().includes(q) ||
      s.gateCode.toLowerCase().includes(q);

    const matchesPostType =
      postTypeFilter === "ALL" || (s.postType ?? "UNARMED") === postTypeFilter;

    let matchesRegion = true;
    if (selectedRegionId !== "ALL") {
      matchesRegion = s.regionId === selectedRegionId;
    } else if (isRegionalManager && auth?.membership?.regionId) {
      matchesRegion = s.regionId === auth.membership.regionId;
    }

    let matchesZone = true;
    if (selectedZoneId !== "ALL") {
      matchesZone = s.zoneId === selectedZoneId;
    }

    return matchesSearch && matchesPostType && matchesRegion && matchesZone;
  });

  const regions = auth?.regions ?? [
    { id: "reg-kampala", name: "Kampala Central" },
    { id: "reg-ent", name: "Entebbe / Wakiso" },
  ];

  const zones = (auth?.zones ?? [
    { id: "zn-ntinda", regionId: "reg-kampala", name: "Ntinda / Nakawa" },
    { id: "zn-kololo", regionId: "reg-kampala", name: "Kololo / Nakasero" },
    { id: "zn-namanve", regionId: "reg-ent", name: "Namanve Industrial" },
  ]).filter((z) => selectedRegionId === "ALL" || z.regionId === selectedRegionId);

  return (
    <div className="space-y-4">
      {/* Search & Add Site */}
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="Search site, client, area, or gate code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm shadow-sm focus:border-emerald-600 focus:outline-none"
        />
        <button
          onClick={onAddSite}
          className={`rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 shrink-0 min-h-[44px] ${showAddSiteButton() ? "" : "opacity-50 cursor-not-allowed"}`}
          disabled={!showAddSiteButton()}
        >
          {showAddSiteButton() ? "+ Add Site" : <span className="text-sm text-slate-600">+ Add Site</span>}
        </button>
      </div>

      {/* Role-Smart Filters */}
      <div className="space-y-2 rounded-2xl bg-slate-50 p-3 border border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Post Type Chips */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-500 mr-1">Post:</span>
            {(["ALL", "ARMED", "UNARMED"] as const).map((type) => (
              <button
                key={type}
                onClick={() => setPostTypeFilter(type)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition min-h-[44px] ${
                  postTypeFilter === type
                    ? "bg-navy-950 text-white shadow-sm"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                {type === "ALL" ? "All Posts" : type.charAt(0) + type.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          {/* Region Filter (Director only) */}
          {isDirector && !showAddSiteButton() && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">Region:</span>
              <select
                value={selectedRegionId}
                onChange={(e) => {
                  setSelectedRegionId(e.target.value);
                  setSelectedZoneId("ALL");
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="ALL">All Regions</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Zone Filter (Director & Regional Manager) */}
          {(isDirector || isRegionalManager) && !showAddSiteButton() && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">Zone:</span>
              <select
                value={selectedZoneId}
                onChange={(e) => setSelectedZoneId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="ALL">All Zones / Districts</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Sites List */}
      <div className="space-y-3">
        {filteredSites.map((site) => {
          const lastCheckIn = getLastCheckIn(site.id);
          const isArmed = site.postType === "ARMED";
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
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isArmed ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {isArmed ? "🛡️ Armed" : "👤 Unarmed"}
                  </span>
                </div>
                <p className="text-sm text-slate-600 mt-0.5">
                  {site.clientName} • <span className="font-medium">{site.areaZone}</span> • Code: <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs font-bold text-navy-950">{site.gateCode}</code>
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
                {onOpenOb && (
                  <button
                    onClick={() => onOpenOb(site)}
                    className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm hover:bg-emerald-100"
                  >
                    OB
                  </button>
                )}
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
            No sites found matching your search or filters.
          </div>
        )}
      </div>
    </div>
  );
}
