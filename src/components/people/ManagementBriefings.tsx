import { useState } from "react";

interface Briefing {
  id: string;
  title: string;
  body: string;
  segment: "ALL" | "REGION" | "SITE";
  readBy: number;
  total: number;
}

const seed: Briefing[] = [
  { id: "1", title: "Shift briefing", body: "All guards report on time.", segment: "ALL", readBy: 3, total: 10 },
];

export function ManagementBriefings() {
  const [briefings] = useState<Briefing[]>(seed);
  const [pin, setPin] = useState("");

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-navy-950">Management Briefings</h3>
      {briefings.map((b) => {
        const pct = b.total ? Math.round((b.readBy / b.total) * 100) : 0;
        return (
          <div key={b.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2">
            <div className="flex justify-between items-start">
              <div>
                <h4 className="font-bold text-navy-950">{b.title}</h4>
                <p className="text-xs text-slate-500">Segment: {b.segment}</p>
              </div>
            </div>
            <p className="text-sm text-slate-700">{b.body}</p>
            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
              <div className="bg-emerald-500 h-2" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-xs text-slate-500">{b.readBy} / {b.total} read ({pct}%)</p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="4-digit PIN"
                className="border border-slate-200 rounded-lg px-2 py-1 text-xs w-24"
              />
              <button className="bg-navy-900 text-white text-xs font-bold px-3 py-1.5 rounded-lg">
                Acknowledge with PIN
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}