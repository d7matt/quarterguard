import { useState } from "react";

interface Briefing {
  id: string;
  title: string;
  body: string;
  segment: "ALL" | "REGION" | "SITE";
  acknowledgedBy: string[];
  targetStaff: string[];
}

export function ManagementBriefings() {
  const [briefings] = useState<Briefing[]>([]);

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-navy-950">Management Briefings</h3>
      {briefings.length === 0 ? (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm text-slate-600">
          No management briefings posted yet.
        </div>
      ) : (
        briefings.map((b) => {
          const acknowledgedCount = b.acknowledgedBy.length;
          const totalTargetStaff = b.targetStaff.length || 1;
          const pct = totalTargetStaff ? Math.round((acknowledgedCount / totalTargetStaff) * 100) : 0;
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
              <p className="text-xs text-slate-500">{acknowledgedCount} / {totalTargetStaff} read ({pct}%)</p>
            </div>
          );
        })
      )}
    </div>
  );
}
