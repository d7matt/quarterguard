import type {
  ClientTicket,
  FacilityCheck,
  PublishedClientEvent,
  Site,
  StructuredIncident,
} from "../types/domain";

export interface PatrolSignal {
  siteId: string;
  status: string;
  timestampUtc?: string;
  deviceTimestampUtc?: string;
}

export interface TimeWindowStat {
  window: string;
  label: string;
  count: number;
  sharePercent: number;
}

export interface HotspotSite {
  siteId: string;
  siteName: string;
  incidentCount: number;
  latestUtc: string | null;
}

export interface IncidentPatternReport {
  totalIncidents: number;
  windows: TimeWindowStat[];
  peakWindow: TimeWindowStat | null;
  hotspots: HotspotSite[];
  recommendations: string[];
}

export type SecurityHealthGrade = "A+" | "A" | "B" | "C" | "N/A";

export interface ClientSecurityHealthScore {
  score: number | null;
  grade: SecurityHealthGrade;
  label: string;
  patrolScore: number;
  ticketScore: number;
  facilityScore: number;
  patrolClearPercent: number;
  resolvedTicketsPercent: number;
  facilityPassPercent: number;
  summary: string;
}

const TIME_WINDOWS = [
  { window: "02:00–05:00", label: "Late Night", matches: (h: number) => h >= 2 && h < 5 },
  { window: "05:00–09:00", label: "Early Shift", matches: (h: number) => h >= 5 && h < 9 },
  { window: "09:00–13:00", label: "Midday", matches: (h: number) => h >= 9 && h < 13 },
  { window: "13:00–18:00", label: "Afternoon", matches: (h: number) => h >= 13 && h < 18 },
  { window: "18:00–22:00", label: "Evening Handover", matches: (h: number) => h >= 18 && h < 22 },
  { window: "22:00–02:00", label: "Night Watch", matches: (h: number) => h >= 22 || h < 2 },
] as const;

function getWindowForTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const hour = date.getHours();
  const match = TIME_WINDOWS.find((w) => w.matches(hour));
  return match ? match.window : null;
}

/**
 * Analyses real incidents and INCIDENT-status patrol events to surface peak
 * risk time windows, repeat-incident hotspot sites, and staffing guidance.
 */
export function analyzeIncidentPatterns(
  incidents: StructuredIncident[],
  patrolEvents: PatrolSignal[],
  sites: Site[]
): IncidentPatternReport {
  const siteNameById = new Map<string, string>();
  for (const s of sites) {
    siteNameById.set(s.id, s.name);
  }

  const signals: Array<{ siteId: string; timestampUtc?: string }> = [];

  for (const inc of incidents) {
    signals.push({ siteId: inc.siteId, timestampUtc: inc.occurredAtUtc });
  }
  for (const ev of patrolEvents) {
    if (ev.status === "INCIDENT") {
      signals.push({
        siteId: ev.siteId,
        timestampUtc: ev.timestampUtc ?? ev.deviceTimestampUtc,
      });
    }
  }

  const windowCounts = new Map<string, number>();
  for (const w of TIME_WINDOWS) windowCounts.set(w.window, 0);

  const siteStats = new Map<string, { count: number; latestUtc: string | null }>();

  for (const sig of signals) {
    const win = getWindowForTimestamp(sig.timestampUtc);
    if (win) {
      windowCounts.set(win, (windowCounts.get(win) ?? 0) + 1);
    }

    const prev = siteStats.get(sig.siteId) ?? { count: 0, latestUtc: null };
    const latestUtc =
      sig.timestampUtc && (!prev.latestUtc || sig.timestampUtc > prev.latestUtc)
        ? sig.timestampUtc
        : prev.latestUtc;
    siteStats.set(sig.siteId, { count: prev.count + 1, latestUtc });
  }

  const totalIncidents = signals.length;
  const windows: TimeWindowStat[] = TIME_WINDOWS.map((w) => {
    const count = windowCounts.get(w.window) ?? 0;
    return {
      window: w.window,
      label: w.label,
      count,
      sharePercent: totalIncidents > 0 ? Math.round((count / totalIncidents) * 100) : 0,
    };
  }).sort((a, b) => b.count - a.count);

  const peakWindow = totalIncidents > 0 && windows[0].count > 0 ? windows[0] : null;

  const hotspots: HotspotSite[] = Array.from(siteStats.entries())
    .filter(([, stat]) => stat.count >= 2)
    .map(([siteId, stat]) => ({
      siteId,
      siteName: siteNameById.get(siteId) ?? siteId,
      incidentCount: stat.count,
      latestUtc: stat.latestUtc,
    }))
    .sort((a, b) => b.incidentCount - a.incidentCount);

  const recommendations: string[] = [];
  if (totalIncidents === 0) {
    recommendations.push("No incidents recorded yet. Maintain standard patrol intervals and awake checks.");
  } else {
    if (peakWindow && (peakWindow.window === "22:00–02:00" || peakWindow.window === "02:00–05:00")) {
      recommendations.push(
        `Peak incidents occur during ${peakWindow.window} (${peakWindow.label}). Schedule extra supervisor spot-checks and shorten patrol intervals overnight.`
      );
    } else if (peakWindow) {
      recommendations.push(
        `Most incidents cluster in ${peakWindow.window} (${peakWindow.label}, ${peakWindow.sharePercent}%). Reinforce gate screening during this window.`
      );
    }

    if (hotspots.length > 0) {
      const top = hotspots[0];
      recommendations.push(
        `Hotspot alert: ${top.siteName} has ${top.incidentCount} repeat incidents. Consider assigning a Senior Armed guard or roving patrol backup.`
      );
    } else {
      recommendations.push(
        "No repeat-incident hotspot sites detected. Continue rotating perimeter checks to prevent predictability."
      );
    }
  }

  return {
    totalIncidents,
    windows,
    peakWindow,
    hotspots,
    recommendations,
  };
}

/**
 * Computes a transparent 0–100 Client Security Health Score and letter grade
 * from real published patrol events, resolved tickets, and facility checks.
 */
export function computeClientSecurityHealthScore(
  publishedEvents: PublishedClientEvent[],
  facilityChecks: FacilityCheck[],
  tickets: ClientTicket[]
): ClientSecurityHealthScore {
  if (
    publishedEvents.length === 0 &&
    facilityChecks.length === 0 &&
    tickets.length === 0
  ) {
    return {
      score: null,
      grade: "N/A",
      label: "Not enough data",
      patrolScore: 0,
      ticketScore: 0,
      facilityScore: 0,
      patrolClearPercent: 0,
      resolvedTicketsPercent: 0,
      facilityPassPercent: 0,
      summary: "Not enough data yet. Scores appear once patrols, checks, or tickets are logged.",
    };
  }

  // 1. Patrol coverage quality (50 pts)
  const patrolClearPercent =
    publishedEvents.length === 0
      ? 100
      : Math.round(
          (publishedEvents.filter((e) => e.status === "ALL_CLEAR").length /
            publishedEvents.length) *
            100
        );
  const patrolScore =
    publishedEvents.length === 0 ? 35 : Math.round((patrolClearPercent / 100) * 50);

  // 2. Ticket resolution rate (25 pts)
  const resolvedTicketsPercent =
    tickets.length === 0
      ? 100
      : Math.round(
          (tickets.filter((t) => t.status === "RESOLVED").length / tickets.length) * 100
        );
  const ticketScore = Math.round((resolvedTicketsPercent / 100) * 25);

  // 3. Facility care inspection pass rate (25 pts)
  let facilityPassPercent = 100;
  let facilityScore = 20;
  if (facilityChecks.length > 0) {
    let passedChecks = 0;
    const totalChecks = facilityChecks.length * 5;
    for (const fc of facilityChecks) {
      if (fc.generatorFuelOk) passedChecks += 1;
      if (fc.perimeterLightsOk) passedChecks += 1;
      if (fc.fireExtinguisherOk) passedChecks += 1;
      if (fc.waterTankOk) passedChecks += 1;
      if (fc.gateLocksOk) passedChecks += 1;
    }
    facilityPassPercent = Math.round((passedChecks / totalChecks) * 100);
    facilityScore = Math.round((facilityPassPercent / 100) * 25);
  }

  const score = Math.max(0, Math.min(100, patrolScore + ticketScore + facilityScore));
  const grade: SecurityHealthGrade =
    score >= 95 ? "A+" : score >= 85 ? "A" : score >= 70 ? "B" : "C";

  const label =
    grade === "A+"
      ? "Outstanding"
      : grade === "A"
        ? "Strong"
        : grade === "B"
          ? "Good"
          : "Attention needed";

  const summary =
    grade === "A+"
      ? "Outstanding site security posture across patrols, tickets, and facility care."
      : grade === "A"
        ? "Strong verified protection with minimal open items."
        : grade === "B"
          ? "Good baseline security; a few open issues need follow-up."
          : "Attention needed: review recent incidents, open tickets, or facility alerts.";

  return {
    score,
    grade,
    label,
    patrolScore,
    ticketScore,
    facilityScore,
    patrolClearPercent,
    resolvedTicketsPercent,
    facilityPassPercent,
    summary,
  };
}
