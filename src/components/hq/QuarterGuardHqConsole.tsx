import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { getAuthContext } from "../../lib/auth";
import {
  buildDirectorInviteSql,
  canAccessHqConsole,
  classifyPilotAdoption,
  computeHqPulseMetrics,
  formatUgx,
  getPilotDaysRemaining,
  isPilotCompany,
} from "../../lib/hq";
import type {
  HqCompanyOverviewRow,
  HqPaymentMethod,
  HqPlanCode,
  HqSubscriptionStatus,
  PlatformAnnouncement,
  SaasPayment,
} from "../../types/domain";

const PLAN_DEFAULTS: Record<HqPlanCode, { days: number; postLimit: number; rateUgx: number }> = {
  "14-NIGHT PILOT": { days: 14, postLimit: 10, rateUgx: 0 },
  STARTER: { days: 30, postLimit: 25, rateUgx: 15000 },
  GROWTH: { days: 30, postLimit: 100, rateUgx: 12000 },
  ENTERPRISE: { days: 30, postLimit: 500, rateUgx: 10000 },
};

const STATUS_OPTIONS: HqSubscriptionStatus[] = [
  "ACTIVE",
  "GRACE_PERIOD",
  "RESTRICTED",
  "SUSPENDED",
];

function statusBadgeClass(status: HqSubscriptionStatus): string {
  switch (status) {
    case "ACTIVE":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "GRACE_PERIOD":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "RESTRICTED":
      return "bg-orange-50 text-orange-800 border-orange-200";
    case "SUSPENDED":
    case "EXPIRED":
      return "bg-red-50 text-red-800 border-red-200";
    default:
      return "bg-slate-50 text-slate-700 border-slate-200";
  }
}

function mapOverviewRow(raw: Record<string, any>): HqCompanyOverviewRow {
  const expiresAt = raw.expires_at ?? raw.expiry_date ?? null;
  const nowMs = Date.now();
  const computedOverdue = expiresAt
    ? Math.max(0, Math.floor((nowMs - new Date(expiresAt).getTime()) / (1000 * 60 * 60 * 24)))
    : 0;

  return {
    companyId: String(raw.company_id ?? raw.id ?? ""),
    companyName: String(raw.company_name ?? raw.name ?? "Unnamed PSO"),
    dutyOfficerPhone: raw.duty_officer_phone ?? null,
    clientDeskPhone: raw.client_desk_phone ?? null,
    planName: String(raw.plan_name ?? "14-NIGHT PILOT"),
    status: (raw.status ?? "ACTIVE") as HqSubscriptionStatus,
    activePosts: Number(raw.active_posts ?? raw.sites_count ?? 0),
    postLimit: Number(raw.post_limit ?? 25),
    monthlyRatePerPostUgx: Number(raw.monthly_rate_per_post_ugx ?? raw.rate_per_post_ugx ?? 0),
    expiresAt,
    overdueDays: Number(raw.overdue_days ?? computedOverdue),
    balanceUgx: Number(raw.balance_ugx ?? raw.unpaid_balance_ugx ?? 0),
    patrols24h: Number(raw.patrols_24h ?? 0),
    incidents24h: Number(raw.incidents_24h ?? 0),
    sitesCount: Number(raw.sites_count ?? raw.active_posts ?? 0),
    createdAt: raw.created_at ?? null,
  };
}

function addDaysIso(baseIso: string | null, days: number): string {
  const baseMs = baseIso ? Math.max(Date.now(), new Date(baseIso).getTime()) : Date.now();
  return new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();
}

export function QuarterGuardHqConsole() {
  const auth = getAuthContext();
  const [rows, setRows] = useState<HqCompanyOverviewRow[]>([]);
  const [payments, setPayments] = useState<SaasPayment[]>([]);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Onboarding wizard state
  const [companyName, setCompanyName] = useState("");
  const [dutyOfficerPhone, setDutyOfficerPhone] = useState("");
  const [clientDeskPhone, setClientDeskPhone] = useState("");
  const [regionName, setRegionName] = useState("Central Region");
  const [zoneName, setZoneName] = useState("Kampala Central");
  const [directorEmail, setDirectorEmail] = useState("");
  const [planCode, setPlanCode] = useState<HqPlanCode>("14-NIGHT PILOT");
  const [postLimit, setPostLimit] = useState<number>(PLAN_DEFAULTS["14-NIGHT PILOT"].postLimit);
  const [ratePerPostUgx, setRatePerPostUgx] = useState<number>(PLAN_DEFAULTS["14-NIGHT PILOT"].rateUgx);
  const [inviteSql, setInviteSql] = useState<string | null>(null);
  const [onboardingBusy, setOnboardingBusy] = useState(false);

  // Payment modal state
  const [paymentTarget, setPaymentTarget] = useState<HqCompanyOverviewRow | null>(null);
  const [payAmountUgx, setPayAmountUgx] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<HqPaymentMethod>("MTN_MOMO");
  const [payReference, setPayReference] = useState("");
  const [payDays, setPayDays] = useState<30 | 90 | 365>(30);
  const [paymentBusy, setPaymentBusy] = useState(false);

  // Announcement form state
  const [annTitle, setAnnTitle] = useState("");
  const [annMessage, setAnnMessage] = useState("");
  const [annBusy, setAnnBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (!supabase) {
      setError("Supabase is not configured. Connect online to load QuarterGuard HQ telemetry.");
      setLoading(false);
      return;
    }

    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc("hq_get_company_overview");
      if (rpcError) {
        // Fallback query from public.companies + public.company_subscriptions
        const [compRes, subRes] = await Promise.all([
          supabase.from("companies").select("id, name, duty_officer_phone, client_desk_phone, created_at"),
          supabase.from("company_subscriptions").select("*"),
        ]);
        if (compRes.error) throw rpcError;
        const subByCompany = new Map<string, any>();
        for (const s of subRes.data ?? []) {
          subByCompany.set(String(s.company_id), s);
        }
        const merged = (compRes.data ?? []).map((c: any) => {
          const s = subByCompany.get(String(c.id)) ?? {};
          return mapOverviewRow({
            company_id: c.id,
            company_name: c.name,
            duty_officer_phone: c.duty_officer_phone,
            client_desk_phone: c.client_desk_phone,
            plan_name: s.plan_name,
            status: s.status,
            active_posts: s.active_posts,
            post_limit: s.post_limit,
            monthly_rate_per_post_ugx: s.monthly_rate_per_post_ugx,
            expires_at: s.expires_at ?? s.expiry_date,
            balance_ugx: s.balance_ugx ?? s.unpaid_balance_ugx,
            created_at: c.created_at,
          });
        });
        setRows(merged);
      } else {
        setRows(Array.isArray(rpcData) ? rpcData.map((r: any) => mapOverviewRow(r)) : []);
      }

      const [payRes, annRes] = await Promise.all([
        supabase.from("saas_payments").select("*").order("created_at", { ascending: false }).limit(20),
        supabase.from("platform_announcements").select("*").order("created_at", { ascending: false }).limit(20),
      ]);

      if (!payRes.error && Array.isArray(payRes.data)) {
        setPayments(
          payRes.data.map((p: any) => ({
            id: String(p.id),
            companyId: String(p.company_id),
            amountUgx: Number(p.amount_ugx ?? 0),
            paymentMethod: (p.payment_method ?? "MTN_MOMO") as HqPaymentMethod,
            referenceCode: String(p.reference_code ?? ""),
            daysExtended: Number(p.days_extended ?? 30),
            recordedAtUtc: String(p.created_at ?? new Date().toISOString()),
            recordedBy: p.recorded_by ?? null,
          })),
        );
      }

      if (!annRes.error && Array.isArray(annRes.data)) {
        setAnnouncements(
          annRes.data.map((a: any) => ({
            id: String(a.id),
            title: String(a.title ?? ""),
            message: String(a.message ?? ""),
            active: Boolean(a.active ?? a.is_active ?? false),
            createdAtUtc: String(a.created_at ?? new Date().toISOString()),
          })),
        );
      }
    } catch (err: any) {
      setError(err?.message ?? "Failed to load HQ overview data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const pulse = useMemo(() => computeHqPulseMetrics(rows), [rows]);
  const pilotRows = useMemo(() => rows.filter((r) => isPilotCompany(r)), [rows]);
  const healthAlerts = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.patrols24h === 0 ||
          !r.dutyOfficerPhone ||
          r.dutyOfficerPhone.trim().length === 0,
      ),
    [rows],
  );

  // Strict client-side guard: never render HQ controls unless isPlatformAdmin === true.
  if (!canAccessHqConsole(auth)) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-base font-bold text-red-800">Access Restricted</p>
        <p className="mt-1 text-sm text-red-700">
          QuarterGuard HQ Console is restricted to platform administrators.
        </p>
      </div>
    );
  }

  const handlePlanChange = (nextPlan: HqPlanCode) => {
    setPlanCode(nextPlan);
    setPostLimit(PLAN_DEFAULTS[nextPlan].postLimit);
    setRatePerPostUgx(PLAN_DEFAULTS[nextPlan].rateUgx);
  };

  const handleOnboardPso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return setError("Supabase is not configured.");
    if (!companyName.trim()) return setError("Please enter a company name.");

    setOnboardingBusy(true);
    setError(null);
    setNotice(null);
    try {
      // 1. Create company record
      const { data: comp, error: compErr } = await supabase
        .from("companies")
        .insert({
          name: companyName.trim(),
          duty_officer_phone: dutyOfficerPhone.trim() || null,
          client_desk_phone: clientDeskPhone.trim() || null,
        })
        .select("id")
        .single();
      if (compErr || !comp) throw compErr ?? new Error("Failed to create company.");
      const newCompanyId = String(comp.id);

      // 2. Create initial region & zone
      const { data: reg, error: regErr } = await supabase
        .from("regions")
        .insert({
          company_id: newCompanyId,
          name: regionName.trim() || "Central Region",
        })
        .select("id")
        .single();
      if (regErr) throw regErr;

      if (reg?.id) {
        const { error: zoneErr } = await supabase.from("zones").insert({
          company_id: newCompanyId,
          region_id: reg.id,
          name: zoneName.trim() || "Kampala Central",
        });
        if (zoneErr) throw zoneErr;
      }

      // 3. Initialize subscription
      const days = PLAN_DEFAULTS[planCode].days;
      const expiresAt = addDaysIso(null, days);
      const { error: subErr } = await supabase.from("company_subscriptions").insert({
        company_id: newCompanyId,
        plan_name: planCode,
        status: "ACTIVE",
        post_limit: Number(postLimit) || PLAN_DEFAULTS[planCode].postLimit,
        monthly_rate_per_post_ugx: Number(ratePerPostUgx) || 0,
        expires_at: expiresAt,
        balance_ugx: 0,
      });
      if (subErr) throw subErr;

      const sql = buildDirectorInviteSql(
        newCompanyId,
        directorEmail.trim() || "director@company.ug",
      );
      setInviteSql(sql);
      setNotice(`Onboarded "${companyName.trim()}" successfully (${planCode}).`);
      setCompanyName("");
      setDutyOfficerPhone("");
      setClientDeskPhone("");
      setDirectorEmail("");
      await loadData();
    } catch (err: any) {
      setError(err?.message ?? "Failed to onboard new PSO.");
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleCopySql = async () => {
    if (!inviteSql) return;
    try {
      await navigator.clipboard.writeText(inviteSql);
      setNotice("Director invite SQL snippet copied to clipboard.");
    } catch {
      setNotice("Could not copy automatically. Please select and copy the SQL snippet.");
    }
  };

  const openPaymentModal = (row: HqCompanyOverviewRow) => {
    setPaymentTarget(row);
    const suggested =
      row.balanceUgx > 0
        ? row.balanceUgx
        : Math.max(0, row.activePosts) * Math.max(0, row.monthlyRatePerPostUgx);
    setPayAmountUgx(suggested);
    setPayMethod("MTN_MOMO");
    setPayReference("");
    setPayDays(30);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !paymentTarget) return;
    if (!payReference.trim()) return setError("Please enter a payment reference code.");

    setPaymentBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { error: payErr } = await supabase.from("saas_payments").insert({
        company_id: paymentTarget.companyId,
        amount_ugx: Number(payAmountUgx) || 0,
        payment_method: payMethod,
        reference_code: payReference.trim(),
        days_extended: payDays,
      });
      if (payErr) throw payErr;

      const nextExpiry = addDaysIso(paymentTarget.expiresAt, payDays);
      const { error: subErr } = await supabase
        .from("company_subscriptions")
        .update({
          status: "ACTIVE",
          balance_ugx: 0,
          expires_at: nextExpiry,
        })
        .eq("company_id", paymentTarget.companyId);
      if (subErr) throw subErr;

      setNotice(
        `Recorded ${formatUgx(payAmountUgx)} for ${paymentTarget.companyName} (+${payDays} days, ACTIVE).`,
      );
      setPaymentTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message ?? "Failed to record payment.");
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleStatusOverride = async (row: HqCompanyOverviewRow, nextStatus: HqSubscriptionStatus) => {
    if (!supabase) return;
    setBusyId(row.companyId);
    setError(null);
    setNotice(null);
    try {
      const { error: subErr } = await supabase
        .from("company_subscriptions")
        .update({ status: nextStatus })
        .eq("company_id", row.companyId);
      if (subErr) throw subErr;

      setRows((prev) =>
        prev.map((r) => (r.companyId === row.companyId ? { ...r, status: nextStatus } : r)),
      );
      setNotice(`${row.companyName} status updated to ${nextStatus}.`);
    } catch (err: any) {
      setError(err?.message ?? "Failed to override subscription status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!annTitle.trim() || !annMessage.trim()) {
      return setError("Announcement title and message are required.");
    }
    setAnnBusy(true);
    setError(null);
    try {
      const { error: annErr } = await supabase.from("platform_announcements").insert({
        title: annTitle.trim(),
        message: annMessage.trim(),
        active: true,
      });
      if (annErr) throw annErr;
      setAnnTitle("");
      setAnnMessage("");
      setNotice("Platform announcement published.");
      await loadData();
    } catch (err: any) {
      setError(err?.message ?? "Failed to create announcement.");
    } finally {
      setAnnBusy(false);
    }
  };

  const handleToggleAnnouncement = async (ann: PlatformAnnouncement) => {
    if (!supabase) return;
    setBusyId(ann.id);
    setError(null);
    try {
      const { error: annErr } = await supabase
        .from("platform_announcements")
        .update({ active: !ann.active })
        .eq("id", ann.id);
      if (annErr) throw annErr;
      setAnnouncements((prev) =>
        prev.map((a) => (a.id === ann.id ? { ...a, active: !a.active } : a)),
      );
    } catch (err: any) {
      setError(err?.message ?? "Failed to toggle announcement.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-2xl bg-navy-950 p-4 text-white shadow-lg border-l-4 border-emerald-400">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              Platform Super Admin
            </p>
            <h1 className="text-lg font-bold">QuarterGuard HQ Console</h1>
            <p className="text-xs text-slate-300">
              Multi-tenant onboarding, SaaS billing, kill-switch & network health.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50"
          >
            {loading ? "Syncing..." : "Refresh"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* 1. 360° SaaS Executive Pulse Strip */}
      <section className="space-y-2">
        <h2 className="text-sm font-bold text-navy-950">1. 360° SaaS Executive Pulse</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Active PSOs</p>
            <p className="text-xl font-bold text-navy-950">{pulse.totalActivePsos}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">14-Night Pilots</p>
            <p className="text-xl font-bold text-indigo-700">{pulse.totalPilots}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Billable Posts</p>
            <p className="text-xl font-bold text-navy-950">{pulse.totalBillablePosts}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Projected MRR</p>
            <p className="text-base font-bold text-emerald-700">
              {formatUgx(pulse.projectedMrrUgx)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Overdue Balance</p>
            <p
              className={`text-base font-bold ${
                pulse.totalOverdueBalanceUgx > 0 ? "text-red-700" : "text-slate-600"
              }`}
            >
              {formatUgx(pulse.totalOverdueBalanceUgx)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">24h Patrol / Inc.</p>
            <p className="text-base font-bold text-navy-950">
              {pulse.patrolVolume24h} /{" "}
              <span className={pulse.incidentVolume24h > 0 ? "text-red-700" : "text-slate-500"}>
                {pulse.incidentVolume24h}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 2. 1-Click New PSO Onboarding Wizard */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-navy-950">2. 1-Click New PSO Onboarding Wizard</h2>
        <form onSubmit={(e) => void handleOnboardPso(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            required
            placeholder="PSO Company Name *"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="email"
            placeholder="Managing Director Email (for SQL)"
            value={directorEmail}
            onChange={(e) => setDirectorEmail(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            placeholder="Duty Officer Phone (e.g. +2567...)"
            value={dutyOfficerPhone}
            onChange={(e) => setDutyOfficerPhone(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            placeholder="Client Desk Phone"
            value={clientDeskPhone}
            onChange={(e) => setClientDeskPhone(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Initial Region (e.g. Central Region)"
            value={regionName}
            onChange={(e) => setRegionName(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Initial Zone (e.g. Kampala Central)"
            value={zoneName}
            onChange={(e) => setZoneName(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={planCode}
            onChange={(e) => handlePlanChange(e.target.value as HqPlanCode)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="14-NIGHT PILOT">14-NIGHT PILOT (14 days)</option>
            <option value="STARTER">STARTER (30 days)</option>
            <option value="GROWTH">GROWTH (30 days)</option>
            <option value="ENTERPRISE">ENTERPRISE (30 days)</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              placeholder="Post Limit"
              value={postLimit}
              onChange={(e) => setPostLimit(Number(e.target.value))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={0}
              placeholder="Rate / Post (UGX)"
              value={ratePerPostUgx}
              onChange={(e) => setRatePerPostUgx(Number(e.target.value))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={onboardingBusy}
            className="sm:col-span-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {onboardingBusy ? "Provisioning PSO..." : "Provision New PSO & Generate Invite SQL"}
          </button>
        </form>

        {inviteSql && (
          <div className="rounded-xl bg-slate-900 p-3 text-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                1-Copy Director Invite SQL
              </p>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
              >
                Copy SQL
              </button>
            </div>
            <pre className="overflow-x-auto text-[11px] font-mono leading-relaxed">{inviteSql}</pre>
          </div>
        )}
      </section>

      {/* 3. Billing, MTN MoMo / Bank Payment Recorder & 3-Stage Kill-Switch */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-navy-950">
          3. Billing, Payments & 3-Stage Kill-Switch
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">
            {loading ? "Loading companies..." : "No PSO companies found."}
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => (
              <div key={row.companyId} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-navy-950">{row.companyName}</p>
                    <p className="text-xs text-slate-600">
                      {row.planName} • Posts: {row.activePosts}/{row.postLimit} • Rate:{" "}
                      {formatUgx(row.monthlyRatePerPostUgx)}/post
                    </p>
                    <p className="text-xs text-slate-500">
                      Expires: {row.expiresAt ? new Date(row.expiresAt).toLocaleDateString() : "—"}{" "}
                      • Overdue: {row.overdueDays}d • Balance:{" "}
                      <span className={row.balanceUgx > 0 ? "font-bold text-red-700" : ""}>
                        {formatUgx(row.balanceUgx)}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(row.status)}`}
                  >
                    {row.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openPaymentModal(row)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Record Payment & Extend
                  </button>
                  {STATUS_OPTIONS.map((statusOption) => (
                    <button
                      key={statusOption}
                      type="button"
                      disabled={busyId === row.companyId || row.status === statusOption}
                      onClick={() => void handleStatusOverride(row, statusOption)}
                      className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors disabled:opacity-40 ${
                        row.status === statusOption
                          ? "bg-navy-950 text-white border-navy-950"
                          : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {statusOption}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {payments.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-600 uppercase mb-1">Recent Recorded Payments</p>
            <ul className="space-y-1 text-xs text-slate-600">
              {payments.slice(0, 5).map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>
                    {p.paymentMethod} • Ref: {p.referenceCode} (+{p.daysExtended}d)
                  </span>
                  <span className="font-semibold text-emerald-700">{formatUgx(p.amountUgx)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 4. Pilot-to-Paid Conversion Tracker */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <h2 className="text-sm font-bold text-navy-950">4. Pilot-to-Paid Conversion Tracker</h2>
        {pilotRows.length === 0 ? (
          <p className="text-sm text-slate-500">No active 14-night pilots right now.</p>
        ) : (
          <div className="space-y-2">
            {pilotRows.map((row) => {
              const daysLeft = getPilotDaysRemaining(row.expiresAt);
              const adoption = classifyPilotAdoption(row);
              const badgeColor =
                adoption === "Ready to Invoice"
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : adoption === "Needs Onboarding Call"
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-indigo-50 text-indigo-800 border-indigo-200";
              return (
                <div
                  key={row.companyId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-navy-950">{row.companyName}</p>
                    <p className="text-xs text-slate-600">
                      {daysLeft}d remaining • {row.sitesCount} sites • {row.patrols24h} patrols (24h)
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor}`}>
                    {adoption}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. System Health & Sync Telemetry */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <h2 className="text-sm font-bold text-navy-950">5. System Health & Sync Telemetry</h2>
        {healthAlerts.length === 0 ? (
          <p className="text-sm text-emerald-700 font-semibold">
            All PSOs reporting patrols in the last 24h with Duty Officer phone configured.
          </p>
        ) : (
          <ul className="space-y-2">
            {healthAlerts.map((row) => (
              <li
                key={row.companyId}
                className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <p className="font-bold">{row.companyName}</p>
                <p>
                  {row.patrols24h === 0 ? "⚠ Zero patrols in last 24h. " : ""}
                  {!row.dutyOfficerPhone ? "⚠ Missing duty_officer_phone." : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Platform Announcements */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-navy-950">6. Platform Announcements</h2>
        <form onSubmit={(e) => void handleCreateAnnouncement(e)} className="space-y-2">
          <input
            type="text"
            placeholder="Release Title (e.g. V4.5.0 Live)"
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Short message shown on PSO Director dashboards"
            value={annMessage}
            onChange={(e) => setAnnMessage(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={annBusy}
            className="rounded-xl bg-navy-950 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {annBusy ? "Publishing..." : "Publish Announcement"}
          </button>
        </form>

        {announcements.length > 0 && (
          <ul className="space-y-2 pt-2 border-t border-slate-100">
            {announcements.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-navy-950">{a.title}</p>
                  <p className="text-xs text-slate-600">{a.message}</p>
                </div>
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => void handleToggleAnnouncement(a)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    a.active
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {a.active ? "ACTIVE" : "HIDDEN"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleRecordPayment(e)}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <h3 className="text-base font-bold text-navy-950">
              Record Payment & Extend — {paymentTarget.companyName}
            </h3>
            <label className="block text-xs font-semibold text-slate-600">
              Amount (UGX)
              <input
                type="number"
                min={0}
                required
                value={payAmountUgx}
                onChange={(e) => setPayAmountUgx(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Payment Method
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as HqPaymentMethod)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="MTN_MOMO">MTN_MOMO</option>
                <option value="AIRTEL_MONEY">AIRTEL_MONEY</option>
                <option value="BANK_EFT">BANK_EFT</option>
                <option value="CASH_RECEIPT">CASH_RECEIPT</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Reference Code
              <input
                type="text"
                required
                placeholder="e.g. MOMO-928371"
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Extend Subscription By
              <select
                value={payDays}
                onChange={(e) => setPayDays(Number(e.target.value) as 30 | 90 | 365)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value={30}>+30 days</option>
                <option value={90}>+90 days</option>
                <option value={365}>+365 days</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={paymentBusy}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {paymentBusy ? "Saving..." : "Confirm Payment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
