import { useState, useEffect } from "react";
import type { PublishedClientEvent, ClientContract, ClientInvoice, ClientNotification, ClientTicket } from "../../types/domain";
import { listPublishedEvents, listNotifications, acknowledgeNotification } from "../../storage/repositories/publishedEvents";
import { listClientContracts, listClientInvoices, listSites } from "../../storage/dataService";
import type { Site } from "../../types/domain";
import { listClientTickets, saveClientTicket } from "../../storage/repositories/tickets";
import { ScreenHeader } from "../ScreenHeader";

export function ClientPortal({ clientId = "c-ntinda" }: { clientId?: string }) {
  const [events, setEvents] = useState<PublishedClientEvent[]>([]);
  const [contracts, setContracts] = useState<ClientContract[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoice[]>([]);
  const [notifications, setNotifications] = useState<ClientNotification[]>([]);
  const [siteNames, setSiteNames] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"activity" | "invoices" | "inbox" | "tickets">("activity");
  const [tickets, setTickets] = useState<ClientTicket[]>([]);
  const [ticketType, setTicketType] = useState<"ROUTINE_FEEDBACK" | "GUARD_REMOVAL_REQUEST">("ROUTINE_FEEDBACK");
  const [ticketSiteId, setTicketSiteId] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketSubmitted, setTicketSubmitted] = useState(false);

  useEffect(() => {
    async function loadClientData() {
      try {
        setLoading(true);
        const [evs, cons, invs, notifs, sites, allTickets] = await Promise.all([
          listPublishedEvents(clientId),
          listClientContracts(),
          listClientInvoices(),
          listNotifications(clientId),
          listSites(),
          listClientTickets(),
        ]);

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
      } catch (err) {
        console.error("Failed to load client portal data:", err);
      } finally {
        setLoading(false);
      }
    }
    loadClientData();
  }, [clientId]);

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

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading Client Portal...</div>;
  }

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Client Security Portal"
        description="Read-only view of published patrol events, active service contracts & invoice status."
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Active Sites & Contracts</p>
          <p className="text-2xl font-black text-navy-950 mt-1">{contracts.length}</p>
          <p className="text-xs text-emerald-600 font-semibold mt-0.5">Services Active</p>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Published Verified Events</p>
          <p className="text-2xl font-black text-navy-950 mt-1">{events.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">Sanitized & Verified Logs</p>
        </div>
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase">Invoice Balance</p>
          <p className="text-2xl font-black text-navy-950 mt-1">
            UGX {totalOutstandingUgx.toLocaleString()}
          </p>
          <p className={`text-xs font-semibold mt-0.5 ${totalOutstandingUgx > 0 ? "text-amber-600" : "text-emerald-600"}`}>
            {totalOutstandingUgx > 0 ? "Payment Pending" : "Account Up to Date"}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex rounded-2xl bg-slate-100 p-1.5 border border-slate-200">
        <button
          onClick={() => setActiveTab("activity")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "activity" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🛡️ Published Patrol Activity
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
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition relative ${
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
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition relative ${
            activeTab === "tickets" ? "bg-white text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🎫 Complaints & Tickets
        </button>
      </div>

      {activeTab === "activity" && (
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
                        n.status === "READ" ? "bg-slate-200 text-slate-700" : "bg-indigo-100 text-indigo-800 font-bold"
                      }`}
                    >
                      {n.status}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-xs text-slate-400">{new Date(n.createdAtUtc).toLocaleString()}</span>
                    {n.status === "UNREAD" ? (
                      <button
                        onClick={() => handleAcknowledge(n.id)}
                        className="rounded-xl bg-indigo-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-indigo-700 transition"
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

      {activeTab === "tickets" && (
        <div className="space-y-6">
          {!ticketSubmitted && (
            <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-navy-950">Submit a Site Complaint or Request</h3>
              <p className="text-xs text-slate-500">Report routine feedback or request an urgent guard removal/replacement.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Site</label>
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
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Type</label>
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
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Description</label>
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
                          className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            t.ticketType === "GUARD_REMOVAL_REQUEST"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {t.ticketType.replace("_", " ").toLowerCase()}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                          t.status === "RESOLVED"
                            ? "bg-emerald-100 text-emerald-800"
                            : t.status === "IN_PROGRESS"
                            ? "bg-blue-100 text-blue-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {t.status}
                      </span>
                      {t.syncedAtUtc ? (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                          title={`Sent to server at ${new Date(t.syncedAtUtc).toLocaleTimeString()}`}
                        >
                          Sent · {new Date(t.syncedAtUtc).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      ) : (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-800 border border-amber-200"
                          title="Saved locally — queued for sync to the cloud"
                        >
                          Saved on phone (Pending sync)
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-700">{t.description}</p>
                    <div className="flex justify-between items-center pt-2">
                      <span className="text-xs text-slate-400">{new Date(t.createdAtUtc).toLocaleString()}</span>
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
      )}
    </div>
  );
}
