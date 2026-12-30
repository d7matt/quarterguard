import { useState, useEffect } from "react";
import { checkProactiveReminders } from "../../lib/clientReminders";
import type { PublishedClientEvent, ClientContract, ClientInvoice, ClientNotification, ClientTicket, ExtraGuardRequest, GuardCommendation, GuardSpecialization, Guard, Site, FacilityCheck, RapidResponseDispatch } from "../../types/domain";
import { listPublishedEvents, listNotifications, acknowledgeNotification } from "../../storage/repositories/publishedEvents";
import { listClientContracts, listClientInvoices, listSites } from "../../storage/dataService";
import { listClientTickets, saveClientTicket } from "../../storage/repositories/tickets";
import { listExtraGuardRequests, createExtraGuardRequest } from "../../storage/repositories/extraGuards";
import { listGuardCommendations, createGuardCommendation } from "../../storage/repositories/commendations";
import { listGuards } from "../../storage/repositories/guards";
import { listClientFacilityChecks } from "../../storage/repositories/facilityChecks";
import { getDatabase } from "../../storage/db";
import { FACILITY_CHECK_ITEMS, formatMaintenanceAlert, hasMaintenanceAlert } from "../../lib/facilityChecks";
import { formatSlaBadgeLabel, formatTriggerSource } from "../../lib/rapidResponse";
import { computeClientSecurityHealthScore } from "../../lib/riskRadar";
import { signOutUser } from "../../lib/auth";
import { getClientDeskPhone } from "../../lib/whatsapp";
import { ScreenHeader } from "../ScreenHeader";

export function ClientPortal({ clientId = "c-ntinda", subState }: { clientId?: string; subState?: string }) {
  const [events, setEvents] = useState<PublishedClientEvent[]>([]);
  const [contracts, setContracts] = useState<ClientContract[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoice[]>([]);
  const [notifications, setNotifications] = useState<ClientNotification[]>([]);
  const [siteNames, setSiteNames] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [activeTab, setActiveTab] = useState<"activity" | "facility" | "invoices" | "inbox" | "tickets" | "extra-guard" | "commendations">("activity");
  const [facilityChecks, setFacilityChecks] = useState<FacilityCheck[]>([]);
  const [rapidDispatches, setRapidDispatches] = useState<RapidResponseDispatch[]>([]);
  const [tickets, setTickets] = useState<ClientTicket[]>([]);
  const [extraRequests, setExtraRequests] = useState<ExtraGuardRequest[]>([]);
  const [commendations, setCommendations] = useState<GuardCommendation[]>([]);
  
  // Extra guard form state
  const [egSiteId, setEgSiteId] = useState("");
  const [egSpecialization, setEgSpecialization] = useState<GuardSpecialization>("UNARMED");
  const [egNumGuards, setEgNumGuards] = useState(1);
  const [egStartDate, setEgStartDate] = useState("");
  const [egDuration, setEgDuration] = useState(12);

  // Commendation form state
  const [commGuardId, setCommGuardId] = useState("");
  const [commRating, setCommRating] = useState(5);
  const [commBadge, setCommBadge] = useState("Alert & Vigilant");
  const [commComment, setCommComment] = useState("");
  const [ticketType, setTicketType] = useState<"ROUTINE_FEEDBACK" | "GUARD_REMOVAL_REQUEST">("ROUTINE_FEEDBACK");
  const [ticketSiteId, setTicketSiteId] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketSubmitted, setTicketSubmitted] = useState(false);
  const [allGuards, setAllGuards] = useState<Guard[]>([]);
  const [reminders, setReminders] = useState<string[]>([]);

  useEffect(() => {
    async function loadClientData() {
      try {
        const [evs, cons, invs, notifs, sites, allTickets, egrs, comms, gds, fChecks, db] = await Promise.all([
          listPublishedEvents(clientId),
          listClientContracts(),
          listClientInvoices(),
          listNotifications(clientId),
          listSites(),
          listClientTickets(),
          listExtraGuardRequests(),
          listGuardCommendations(),
          listGuards(),
          listClientFacilityChecks(clientId),
          getDatabase(),
        ]);

        const allDispatches = await db.rapidResponseDispatches.toArray();
        const publishedDispatches = allDispatches
          .filter((d) => d.publishedToClient && d.clientId === clientId)
          .sort((a, b) => b.alarmReceivedUtc.localeCompare(a.alarmReceivedUtc));
        setRapidDispatches(publishedDispatches);

        setReminders(await checkProactiveReminders(clientId));

        const siteMap: Record<string, string> = {};
        sites.forEach((s) => {
          siteMap[s.id] = s.name;
        });
        setSiteNames(siteMap);
        setSites(sites);
        setEvents(evs);
        setContracts(cons.filter((c) => c.clientId === clientId));
        setInvoices(invs.filter((i) => i.clientId === clientId));
        setNotifications(notifs);
        setTickets(allTickets.filter((t) => t.clientId === clientId));
        setExtraRequests(egrs.filter(r => r.clientId === clientId));
        setCommendations(comms.filter(c => c.clientId === clientId));
        setAllGuards(gds);
        setFacilityChecks(fChecks);
      } catch (err) {
        console.error("Failed to load client portal data:", err);
      }
    }
    loadClientData();
  }, [clientId]);

  // Show subscription hold screen if restricted/suspended
  const isServiceHeld = subState === 'RESTRICTED' || subState === 'SUSPENDED';

  /** Sites belonging strictly to this client (clientId), for the ticket picker. */
  const clientSites = sites.filter((s) => s.clientId === clientId);

  const handleAcknowledge = async (notifId: string) => {
    await acknowledgeNotification(notifId);
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, status: "READ", acknowledgedAtUtc: new Date().toISOString() } : n))
    );
  };

  const totalOutstandingUgx = invoices
    .filter((inv) => inv.status !== "PAID")
    .reduce((sum, inv) => sum + inv.amountUgx, 0);

  const healthScore = computeClientSecurityHealthScore(events, facilityChecks, tickets);

  if (isServiceHeld) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white p-6 text-center">
        <div className="w-20 h-20 bg-amber-600 rounded-full flex items-center justify-center mb-6 animate-pulse">
          <span className="text-4xl font-bold">⚠️</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">Client reporting portal is temporarily paused</h1>
        <p className="text-slate-600 mb-6 text-lg">Please contact your security provider</p>
        <button
          onClick={() => window.location.reload()}
          className="w-full max-w-sm py-3 bg-navy-900 text-white rounded-xl font-bold text-lg transition-colors mb-4"
        >
          Refresh
        </button>
        <button
          onClick={() => {
            const deskPhone = getClientDeskPhone().trim();
            if (deskPhone) {
              window.location.href = `tel:${deskPhone}`;
            } else {
              alert("Company client support desk phone is not configured yet. Please reach out to your security provider directly.");
            }
          }}
          className="w-full max-w-sm py-3 bg-amber-600 hover:bg-amber-700 rounded-xl font-bold text-lg transition-colors"
        >
          Contact Support{getClientDeskPhone().trim() ? ` (${getClientDeskPhone().trim()})` : ""}
        </button>
      </div>
    );
  }

  // Tickets section
  const ticketsSection = (
    <div className="space-y-6">
      {!ticketSubmitted && (
        <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-navy-950">Submit a Site Complaint or Request</h3>
          <p className="text-xs text-slate-500">Report routine feedback or request an urgent guard removal/replacement.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Site</label>
              <select
                value={ticketSiteId}
                onChange={(e) => setTicketSiteId(e.target.value)}
                className="w-full border border-slate-200 rounded-lg p-2 text-sm"
                disabled={clientSites.length === 0}
              >
                <option value="">— Select a site —</option>
                {clientSites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              {clientSites.length === 0 && (
                <p className="text-[10px] text-rose-600 mt-1 italic">No sites found for your account.</p>
              )}
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Type</label>
              <select
                value={ticketType}
                onChange={(e) => setTicketType(e.target.value as "ROUTINE_FEEDBACK" | "GUARD_REMOVAL_REQUEST")}
                className="w-full border border-slate-200 rounded-lg p-2 text-sm"
              >
                <option value="ROUTINE_FEEDBACK">Routine Site Feedback</option>
                <option value="GUARD_REMOVAL_REQUEST">Guard Removal Request</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Description</label>
              <textarea
                value={ticketDescription}
                onChange={(e) => setTicketDescription(e.target.value)}
                placeholder="Describe your concern or reason for requesting guard removal…"
                className="w-full border border-slate-200 rounded-lg p-2 text-sm"
                rows={4}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={async () => {
                if (!ticketSiteId) { alert("Please select a site."); return; }
                const ticket: ClientTicket = {
                  id: `ticket-${Date.now()}`,
                  companyId: "company-1",
                  clientId,
                  siteName: clientSites.find((s) => s.id === ticketSiteId)?.name ?? ticketSiteId,
                  ticketType,
                  description: ticketDescription.trim(),
                  status: ticketType === "GUARD_REMOVAL_REQUEST" ? "OPEN" : "OPEN",
                  createdAtUtc: new Date().toISOString(),
                };
                await saveClientTicket(ticket);
                setTickets([ticket, ...tickets]);
                setTicketSiteId("");
                setTicketDescription("");
                setTicketSubmitted(true);
              }}
              className="flex-1 py-2.5 bg-navy-900 text-white rounded-xl font-bold text-xs shadow-sm hover:bg-navy-800 transition"
            >
              Submit Ticket
            </button>
            <button
              onClick={() => {
                setTicketSiteId("");
                setTicketDescription("");
                setTicketSubmitted(false);
              }}
              className="px-4 py-2.5 text-slate-600 rounded-xl font-semibold border border-slate-200 text-xs hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-navy-950">Your Tickets</h3>
        {tickets.length === 0 ? (
          <p className="text-sm text-slate-500 italic">No tickets submitted yet.</p>
        ) : (
          <div className="space-y-3">
            {tickets.map((t) => (
              <div key={t.id} className="p-4 rounded-2xl border border-slate-100 space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="font-bold text-sm text-navy-950">{t.siteName}</h4>
                    <span
                      className={`inline-block text-[10px] px-2 py-0.5 rounded-bold font-bold ${
                        t.ticketType === "GUARD_REMOVAL_REQUEST"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {t.ticketType.replace("_", " ").toLowerCase()}
                    </span>
                  </div>
                  <div className="text-right">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-bold font-bold ${
                        t.status === "RESOLVED"
                          ? "bg-emerald-100 text-emerald-800"
                          : t.status === "IN_PROGRESS"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {t.status}
                    </span>
                    <br />
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-bold font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 mt-1 inline-block"
                    >
                      {t.syncedAtUtc ? `Sent · ${new Date(t.syncedAtUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved on phone'}
                    </span>
                  </div>
                </div>
                <p className="text-sm text-slate-700">{t.description}</p>
                <div className="flex justify-between items-center pt-2">
                  <span className="text-xs text-slate-600">{new Date(t.createdAtUtc).toLocaleString()}</span>
                  {t.resolvedAtUtc && (
                    <span className="text-xs text-emerald-600 font-semibold">
                      Resolved at {new Date(t.resolvedAtUtc).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                {t.ticketType === "GUARD_REMOVAL_REQUEST" && t.status === "OPEN" && (
                  <p className="text-xs text-rose-600 font-bold mt-2">
                    ⚠️ Urgent Guard Removal Request routed to Director / Regional Manager queue.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // Extra Guard section
  const extraGuardSection = (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-navy-950">Order Extra Guard / Event Cover</h3>
        <p className="text-xs text-slate-500">Request additional security for events or temporary cover.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
           <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Site</label>
            <select value={egSiteId} onChange={(e) => setEgSiteId(e.target.value)} className="w-full border border-slate-200 rounded-lg p-2 text-sm">
              <option value="">— Select a site —</option>
              {clientSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Specialization</label>
            <select value={egSpecialization} onChange={(e) => setEgSpecialization(e.target.value as any)} className="w-full border border-slate-200 rounded-lg p-2 text-sm">
              <option value="UNARMED">Unarmed</option>
              <option value="ARMED">Armed</option>
              <option value="K9_HANDLER">K9 Handler</option>
              <option value="VIP_CPO">VIP CPO</option>
              <option value="ESCORT_CIT">Escort CIT</option>
              <option value="EVENT_STEWARD">Event Steward</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Number of Guards</label>
            <input type="number" min={1} value={egNumGuards} onChange={(e) => setEgNumGuards(parseInt(e.target.value) || 1)} className="w-full border border-slate-200 rounded-lg p-2 text-sm" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Start Date/Time</label>
            <input type="datetime-local" value={egStartDate} onChange={(e) => setEgStartDate(e.target.value)} className="w-full border border-slate-200 rounded-lg p-2 text-sm" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Duration (Hours)</label>
            <input type="number" min={1} value={egDuration} onChange={(e) => setEgDuration(parseInt(e.target.value) || 1)} className="w-full border border-slate-200 rounded-lg p-2 text-sm" />
          </div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex flex-col justify-center">
             <p className="text-[10px] font-bold text-slate-600 uppercase">Estimated Cost</p>
             <p className="text-lg font-black text-navy-950">UGX {((egNumGuards * egDuration * 5000) * (egSpecialization === 'UNARMED' ? 1 : 1.5)).toLocaleString()}</p>
          </div>
        </div>
        <button 
          onClick={async () => {
            if (!egSiteId || !egStartDate) { alert("Please fill all fields."); return; }
            const est = (egNumGuards * egDuration * 5000) * (egSpecialization === 'UNARMED' ? 1 : 1.5);
            const req = await createExtraGuardRequest({
              clientId,
              siteId: egSiteId,
              specialization: egSpecialization,
              numGuards: egNumGuards,
              startDate: egStartDate,
              durationHours: egDuration,
              estimatedCostUgx: est
            });
            setExtraRequests([req, ...extraRequests]);
            alert("Request submitted!");
          }}
          className="w-full py-3 bg-navy-900 text-white rounded-xl font-bold text-sm shadow-sm hover:bg-navy-800 transition"
        >
          Submit Extra Guard Order
        </button>
      </div>
      <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-navy-950">Order History</h3>
        {extraRequests.length === 0 ? <p className="text-sm text-slate-500 italic">No orders yet.</p> : (
          <div className="space-y-3">
            {extraRequests.map(r => (
              <div key={r.id} className="p-4 rounded-2xl border border-slate-100 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm text-navy-950">{siteNames[r.siteId] || 'Site'} • {r.specialization} x{r.numGuards}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${r.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{r.status}</span>
                </div>
                <p className="text-xs text-slate-500">{new Date(r.startDate).toLocaleString()} ({r.durationHours}h)</p>
                <div className="flex justify-between items-center mt-2">
                   <span className="text-[10px] px-2 py-0.5 rounded-bold font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {r.syncedAtUtc ? `Sent · ${new Date(r.syncedAtUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved on phone'}
                  </span>
                  <span className="text-xs font-bold text-navy-950">UGX {r.estimatedCostUgx.toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // Commendations section
  const commendationsSection = (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-navy-950">Give Guard Props & Service Rating</h3>
        <p className="text-xs text-slate-500">Commend a guard for excellent service or professional conduct.</p>
        <div className="space-y-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Select Guard</label>
            <select value={commGuardId} onChange={(e) => setCommGuardId(e.target.value)} className="w-full border border-slate-200 rounded-lg p-2 text-sm">
              <option value="">— Select a guard —</option>
              {allGuards.filter(g => g.active).map(g => (
                <option key={g.id} value={g.id}>{g.name} ({g.badgeForceId})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Rating</label>
            <div className="flex gap-2">
              {[1,2,3,4,5].map(star => (
                <button key={star} onClick={() => setCommRating(star)} className={`text-2xl ${star <= commRating ? 'text-amber-400' : 'text-slate-200'}`}>★</button>
              ))}
            </div>
          </div>
          <div>
             <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Badge Tag</label>
             <select value={commBadge} onChange={(e) => setCommBadge(e.target.value)} className="w-full border border-slate-200 rounded-lg p-2 text-sm">
                <option value="Alert & Vigilant">Alert & Vigilant</option>
                <option value="Smart Turnout">Smart Turnout</option>
                <option value="Stopped Unauthorized Entry">Stopped Unauthorized Entry</option>
                <option value="Professional Conduct">Professional Conduct</option>
                <option value="Helpful & Courteous">Helpful & Courteous</option>
             </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Comment</label>
            <textarea value={commComment} onChange={(e) => setCommComment(e.target.value)} className="w-full border border-slate-200 rounded-lg p-2 text-sm" rows={3} placeholder="Write a brief comment…"/>
          </div>
          <button 
            onClick={async () => {
              if (!commGuardId || !commComment) { alert("Please select a guard and add a comment."); return; }
              const comm = await createGuardCommendation({
                clientId,
                guardId: commGuardId,
                rating: commRating,
                badgeTag: commBadge,
                comment: commComment
              });
              setCommendations([comm, ...commendations]);
              alert("Commendation sent!");
              setCommComment("");
              setCommGuardId("");
            }}
            className="w-full py-3 bg-navy-900 text-white rounded-xl font-bold text-sm shadow-sm hover:bg-navy-800 transition"
          >
            Award Guard Props
          </button>
        </div>
      </div>
      <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-navy-950">Your Commendations</h3>
        {commendations.length === 0 ? <p className="text-sm text-slate-500 italic">No commendations yet.</p> : (
           <div className="space-y-3">
             {commendations.map(c => {
               const guard = allGuards.find(g => g.id === c.guardId);
               return (
                 <div key={c.id} className="p-4 rounded-2xl border border-slate-100 space-y-1">
                   <div className="flex justify-between items-center">
                     <span className="font-bold text-sm text-navy-950">{guard?.name || 'Guard'}</span>
                     <div className="flex text-amber-400 text-xs">
                       {Array.from({length: c.rating}).map((_, i) => <span key={i}>★</span>)}
                     </div>
                   </div>
                   <p className="text-[10px] font-bold text-emerald-600 uppercase">{c.badgeTag}</p>
                   <p className="text-sm text-slate-700">{c.comment}</p>
                   <p className="text-[10px] text-slate-600 pt-1">{new Date(c.createdAtUtc).toLocaleDateString()}</p>
                 </div>
               );
             })}
           </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <ScreenHeader
          title="Client Security Portal"
          description="Read-only view of published patrol events, active service contracts & invoice status."
        />
        <button
          type="button"
          onClick={() => void signOutUser()}
          className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Sign Out
        </button>
      </div>

      {reminders.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-3xl space-y-2">
          <p className="text-xs font-bold text-amber-900 uppercase">⚠️ Proactive Client Reminders</p>
          {reminders.map((r, i) => (
            <p key={i} className="text-xs text-amber-800 font-medium">• {r}</p>
          ))}
        </div>
      )}

      {/* Security Health Score Card (V4.4.0) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <div
            className={`h-16 w-16 rounded-2xl flex flex-col items-center justify-center border-2 ${
              healthScore.grade === "N/A"
                ? "bg-slate-50 border-slate-200 text-slate-600"
                : healthScore.grade === "A+" || healthScore.grade === "A"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                  : healthScore.grade === "B"
                    ? "bg-amber-50 border-amber-300 text-amber-900"
                    : "bg-rose-50 border-rose-300 text-rose-900"
            }`}
          >
            <span className="text-2xl font-black leading-none">{healthScore.grade}</span>
            <span className="text-[10px] font-bold">
              {healthScore.score === null ? "—" : `${healthScore.score}/100`}
            </span>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Security Health Score
            </p>
            <p className="text-sm font-bold text-navy-950">
              {healthScore.score === null ? healthScore.label : "Verified Site Protection"}
            </p>
            <p className="text-xs text-slate-600">{healthScore.summary}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:ml-auto w-full sm:w-auto text-center text-[10px]">
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <p className="font-bold text-slate-500 uppercase">Patrols</p>
            <p className="text-sm font-black text-navy-950">
              {healthScore.score === null ? "—" : `${healthScore.patrolClearPercent}%`}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <p className="font-bold text-slate-500 uppercase">Tickets</p>
            <p className="text-sm font-black text-navy-950">
              {healthScore.score === null ? "—" : `${healthScore.resolvedTicketsPercent}%`}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <p className="font-bold text-slate-500 uppercase">Facility</p>
            <p className="text-sm font-black text-navy-950">
              {healthScore.score === null ? "—" : `${healthScore.facilityPassPercent}%`}
            </p>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Active Sites & Contracts</p>
          <p className="text-2xl font-black text-navy-950 mt-1">{contracts.length}</p>
          <p className={`text-xs font-semibold mt-0.5 ${contracts.length === 0 ? "text-slate-500" : "text-emerald-600"}`}>
            {contracts.length === 0 ? "No sites linked yet" : "Services Active"}
          </p>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Published Verified Events</p>
          <p className="text-2xl font-black text-navy-950 mt-1">{events.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">Sanitized & Verified Logs</p>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Invoice Balance</p>
          {contracts.length === 0 && invoices.length === 0 ? (
            <>
              <p className="text-lg font-black text-slate-500 mt-1">Billing status unavailable</p>
              <p className="text-xs text-slate-600 mt-0.5">No contract or invoice records synced</p>
            </>
          ) : (
            <>
              <p className="text-2xl font-black text-navy-950 mt-1">
                UGX {totalOutstandingUgx.toLocaleString()}
              </p>
              <p className={`text-xs font-semibold mt-0.5 ${totalOutstandingUgx > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                {totalOutstandingUgx > 0 ? "Payment Pending" : "Account Up to Date"}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 rounded-2xl bg-slate-100 p-1.5 border border-slate-200">
        <button
          onClick={() => setActiveTab("activity")}
          className={`flex-1 min-w-[110px] rounded-xl py-2 px-2 text-xs sm:text-sm font-semibold transition ${
            activeTab === "activity" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🛡️ Patrol Activity
        </button>
        <button
          onClick={() => setActiveTab("facility")}
          className={`flex-1 min-w-[110px] rounded-xl py-2 px-2 text-xs sm:text-sm font-semibold transition ${
            activeTab === "facility" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🏢 Facility Checks
          {facilityChecks.some((c) => hasMaintenanceAlert(c)) && (
            <span className="ml-1.5 inline-block w-2 h-2 rounded-full bg-amber-500"></span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("invoices")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "invoices" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          💳 Contracts & Balance
        </button>
        <button
          onClick={() => setActiveTab("inbox")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "inbox" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          📬 Notifications & Notices
          {notifications.some((n) => n.status === "UNREAD") && (
            <span className="ml-2 inline-block w-2 h-2 rounded-full bg-rose-500"></span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("tickets")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "tickets" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🎫 Complaints
        </button>
        <button
          onClick={() => setActiveTab("extra-guard")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "extra-guard" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          ➕ Extra Guard
        </button>
        <button
          onClick={() => setActiveTab("commendations")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "commendations" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          ⭐ Props
        </button>
      </div>

      {activeTab === "activity" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-navy-950">Rapid Response &amp; Alarm SLA Proof</h3>
            {rapidDispatches.length === 0 ? (
              <p className="text-sm text-slate-500 italic">No published rapid response dispatches yet.</p>
            ) : (
              <div className="space-y-3">
                {rapidDispatches.map((d) => {
                  const slaBadge = formatSlaBadgeLabel(d);
                  return (
                    <div key={d.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5">
                      <div className="flex flex-wrap justify-between items-center gap-2">
                        <span className="font-bold text-sm text-navy-950">
                          {d.siteName || siteNames[d.siteId ?? ""] || "Site"} · {d.vehicleCallsign}
                        </span>
                        {slaBadge && (
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                              d.slaMet
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {slaBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600">
                        {formatTriggerSource(d.triggerSource)} · Trigger: {new Date(d.alarmReceivedUtc).toLocaleString()}
                      </p>
                      <p className="text-xs text-slate-600">
                        Arrived: {d.arrivedOnSceneUtc ? new Date(d.arrivedOnSceneUtc).toLocaleString() : "Pending"} · Duration: {d.responseMinutes != null ? `${d.responseMinutes} min` : "—"}
                      </p>
                      {d.sceneOutcome && (
                        <p className="text-xs text-slate-700 bg-white rounded-xl border border-slate-100 p-2.5">
                          {d.sceneOutcome}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-navy-950">Verified Patrol & Incident Log</h3>
          {events.length === 0 ? (
            <p className="text-sm text-slate-500 italic">No published events for your account yet.</p>
          ) : (
            <div className="space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-sm text-navy-950">
                      {siteNames[ev.siteId] || "Site"}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        ev.status === "INCIDENT"
                          ? "bg-rose-100 text-rose-800"
                          : ev.status === "RELIEF_LATE"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{new Date(ev.timestampUtc).toLocaleString()}</p>
                  <p className="text-sm text-slate-800 font-medium">{ev.notes}</p>
                  {ev.inspectionSummary && (
                    <p className="text-xs text-slate-600 italic bg-white p-2.5 rounded-xl border border-slate-100 mt-2">
                      Inspection Details: {ev.inspectionSummary}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      {activeTab === "facility" && (
        <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-navy-950">Facility &amp; Safety Checks</h3>
          <p className="text-xs text-slate-500">
            Value-added gate inspection logs covering generators, perimeter lighting, fire extinguishers, water tanks, and gate locks.
          </p>
          {facilityChecks.length === 0 ? (
            <p className="text-sm text-slate-500 italic">No published facility checks yet.</p>
          ) : (
            <div className="space-y-3">
              {facilityChecks.map((check) => {
                const alert = hasMaintenanceAlert(check);
                return (
                  <div
                    key={check.id}
                    className={`p-4 rounded-2xl border space-y-2 ${
                      alert ? "bg-amber-50/70 border-amber-200" : "bg-slate-50 border-slate-100"
                    }`}
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <span className="font-bold text-sm text-navy-950">
                          {check.siteName || siteNames[check.siteId] || "Site"}
                        </span>
                        <p className="text-xs text-slate-500">
                          {new Date(check.checkedAtUtc).toLocaleString()} · Checked by {check.checkedByName || "Guard"}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                          alert ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {alert ? "Maintenance Alert" : "All OK"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {FACILITY_CHECK_ITEMS.map((item) => {
                        const ok = check[item.field];
                        return (
                          <div
                            key={item.field}
                            className={`rounded-xl px-2.5 py-1.5 text-xs font-medium flex items-center justify-between border ${
                              ok
                                ? "bg-white border-emerald-200 text-emerald-800"
                                : "bg-amber-100/70 border-amber-300 text-amber-900 font-bold"
                            }`}
                          >
                            <span>{item.label}</span>
                            <span>{ok ? "✓" : "!"}</span>
                          </div>
                        );
                      })}
                    </div>

                    {alert && (
                      <p className="text-xs font-semibold text-amber-900">
                        ⚠️ {formatMaintenanceAlert(check)}
                      </p>
                    )}
                    {check.maintenanceNote && (
                      <p className="text-xs text-slate-700 bg-white rounded-xl border border-slate-200 p-2.5">
                        Note: {check.maintenanceNote}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "invoices" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-navy-950">Active Service Renewal Contracts</h3>
            {contracts.length === 0 ? (
              <p className="text-sm text-slate-500 italic">No active contracts found.</p>
            ) : (
              <div className="space-y-3">
                {contracts.map((c) => (
                  <div key={c.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center">
                    <div>
                      <p className="font-bold text-sm text-navy-950">{siteNames[c.siteId] || "Site Contract"}</p>
                      <p className="text-xs text-slate-500">Daily Post Rate: UGX {c.dailyPostValueUgx.toLocaleString()}</p>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                      Active Contract
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-navy-950">Invoices & Account Balance</h3>
            {invoices.length === 0 ? (
              <p className="text-sm text-slate-500 italic">No invoices issued yet.</p>
            ) : (
              <div className="space-y-3">
                {invoices.map((inv) => (
                  <div key={inv.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center">
                    <div>
                      <p className="font-bold text-sm text-navy-950">Invoice #{inv.id}</p>
                      <p className="text-xs text-slate-500">Due Date: {inv.dueDate}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-sm text-navy-950">UGX {inv.amountUgx.toLocaleString()}</p>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          inv.status === "PAID"
                            ? "bg-emerald-100 text-emerald-800"
                            : inv.status === "OVERDUE"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "inbox" && (
        <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-navy-950">In-App Notification Inbox</h3>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 italic">No notifications in your inbox.</p>
          ) : (
            <div className="space-y-3">
              {notifications.map((n) => (
                <div key={n.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-sm text-navy-950">{n.title}</h4>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        n.status === "READ" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-900 font-bold"
                      }`}
                    >
                      {n.status}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-xs text-slate-600">{new Date(n.createdAtUtc).toLocaleString()}</span>
                    {n.status === "UNREAD" ? (
                      <button
                        onClick={() => handleAcknowledge(n.id)}
                        className="rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-emerald-700 transition"
                      >
                        Acknowledge Notice
                      </button>
                    ) : (
                      <span className="text-xs text-emerald-600 font-semibold">
                        ✓ Acknowledged at {new Date(n.acknowledgedAtUtc || "").toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "tickets" && ticketsSection}
      {activeTab === "extra-guard" && extraGuardSection}
      {activeTab === "commendations" && commendationsSection}
    </div>
  );
}
