import { analyzeIncidentPatterns } from "../../lib/riskRadar";
import type { CheckInLog, Guard, Site, StructuredIncident } from "../../types/domain";

interface RiskRadarCardProps {
  incidents: StructuredIncident[];
  logs: CheckInLog[];
  sites: Site[];
  guards?: Guard[];
  onAcknowledgeSos?: (sosLog: CheckInLog) => void;
}

export function RiskRadarCard({ incidents, logs, sites, guards = [], onAcknowledgeSos }: RiskRadarCardProps) {
  const report = analyzeIncidentPatterns(incidents, logs, sites);
  const topWindows = report.windows.filter((w) => w.count > 0).slice(0, 3);
  const sosAlerts = logs
    .filter((l) => l.kind === "SOS" || l.status === "EMERGENCY_SOS")
    .sort((a, b) => (b.timestampUtc || "").localeCompare(a.timestampUtc || ""))
    .slice(0, 3);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      {sosAlerts.length > 0 && (
        <div className="space-y-2" role="alert">
          {sosAlerts.map((sos) => {
            const siteName = sites.find((s) => s.id === sos.siteId)?.name ?? "Unknown Site";
            const guardName = guards.find((g) => g.id === sos.guardId)?.name ?? sos.guardId;
            return (
              <div
                key={sos.id}
                className="rounded-xl border-2 border-red-700 bg-red-600 text-white p-3 space-y-2"
              >
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-red-100">
                    🚨 EMERGENCY SOS
                  </p>
                  <p className="text-sm font-black">{siteName}</p>
                  <p className="text-[11px] font-semibold text-red-50">
                    Guard: {guardName} · {new Date(sos.timestampUtc).toLocaleString()}
                  </p>
                </div>
                {onAcknowledgeSos && (
                  <button
                    type="button"
                    onClick={() => onAcknowledgeSos(sos)}
                    className="w-full min-h-[40px] rounded-lg bg-white text-red-700 text-xs font-black hover:bg-red-50"
                  >
                    Acknowledge &amp; Dispatch Response
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
            Risk 360 Radar
          </p>
          <h3 className="text-sm font-bold text-navy-950">
            Incident Pattern &amp; Hotspot Radar
          </h3>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
            report.totalIncidents === 0
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : report.hotspots.length > 0
                ? "bg-rose-50 text-rose-800 border border-rose-200"
                : "bg-amber-50 text-amber-800 border border-amber-200"
          }`}
        >
          {report.totalIncidents} Signal{report.totalIncidents === 1 ? "" : "s"}
        </span>
      </div>

      {report.totalIncidents === 0 ? (
        <p className="text-xs text-slate-600 bg-emerald-50/70 border border-emerald-100 rounded-xl p-3">
          No incidents or incident-flagged patrols recorded yet. Risk Radar will automatically highlight peak windows and repeat hotspots as events arrive.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2">
            <p className="text-[10px] font-bold uppercase text-slate-500">
              Peak Time Windows
            </p>
            {topWindows.map((w) => (
              <div key={w.window} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="font-semibold text-navy-950">
                    {w.window} ({w.label})
                  </span>
                  <span className="text-slate-600">
                    {w.count} ({w.sharePercent}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-500"
                    style={{ width: `${Math.max(8, w.sharePercent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2">
            <p className="text-[10px] font-bold uppercase text-slate-500">
              Repeat-Incident Hotspots
            </p>
            {report.hotspots.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                No site has repeat incidents yet.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {report.hotspots.slice(0, 4).map((h) => (
                  <li
                    key={h.siteId}
                    className="flex items-center justify-between text-[11px]"
                  >
                    <span className="font-semibold text-navy-950 truncate pr-2">
                      {h.siteName}
                    </span>
                    <span className="shrink-0 rounded-full bg-rose-100 text-rose-800 px-2 py-0.5 font-bold text-[10px]">
                      {h.incidentCount} incidents
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-navy-950/5 border border-slate-200 p-2.5 space-y-1">
        <p className="text-[10px] font-bold uppercase text-slate-500">
          Recommended Action
        </p>
        {report.recommendations.map((rec, idx) => (
          <p key={idx} className="text-xs text-slate-700">
            • {rec}
          </p>
        ))}
      </div>
    </div>
  );
}
