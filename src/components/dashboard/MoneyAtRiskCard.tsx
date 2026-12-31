import React from 'react';
import type { ClientContract, ClientInvoice, RosterAssignment } from '../../types/domain';

interface MoneyAtRiskCardProps {
  rosters: RosterAssignment[];
  contracts: ClientContract[];
  invoices: ClientInvoice[];
}

export const MoneyAtRiskCard: React.FC<MoneyAtRiskCardProps> = ({ rosters, contracts, invoices }) => {
  // 1. Empty posts tonight exposure
  const emptyPosts = rosters.filter(r => r.status === 'SCHEDULED' || r.assignedGuardId === 'unassigned').length;
  // Use a default value if contract not found, or sum them up
  const emptyExposure = rosters
    .filter(r => r.status === 'SCHEDULED' || r.assignedGuardId === 'unassigned')
    .reduce((acc, r) => {
      const contract = contracts.find(c => c.siteId === r.siteId);
      return acc + (contract?.dailyPostValueUgx || 50000); // Default 50k if missing
    }, 0);

  // 2. Overdue invoices
  const overdueAmount = invoices
    .filter(inv => inv.status === 'OVERDUE')
    .reduce((acc, inv) => acc + inv.amountUgx, 0);

  // 3. Double shift overtime exposure
  // This logic is a bit simplified for now: 
  // we look for guards assigned to multiple shifts in the last 24h
  // For the sake of this card, we'll estimate it.
  const doubleShiftExposure = 0; // Placeholder for now, will implement logic in step 2

  const totalRisk = emptyExposure + overdueAmount + doubleShiftExposure;

  const copyBrief = () => {
    const now = new Date();
    const brief = `*06:00 AM Money-at-Risk Brief*\n` +
      `Date: ${now.toLocaleDateString()}\n\n` +
      `• Empty Posts: ${emptyPosts} (UGX ${emptyExposure.toLocaleString()})\n` +
      `• Overdue Invoices: UGX ${overdueAmount.toLocaleString()}\n` +
      `• Double-Shift Overtime: UGX ${doubleShiftExposure.toLocaleString()}\n\n` +
      `*Total Exposure: UGX ${totalRisk.toLocaleString()}*`;
    
    navigator.clipboard.writeText(brief);
    alert('Brief copied to clipboard!');
  };

  const riskBadgeClass = totalRisk > 0 ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700";

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="text-sm font-bold text-navy-900 uppercase tracking-wider">Money at Risk</h3>
          <p className="text-2xl font-black text-navy-700">UGX {totalRisk.toLocaleString()}</p>
        </div>
        <button 
          onClick={copyBrief}
          className="bg-navy-900 text-white text-base font-bold py-2 px-4 rounded-lg hover:bg-navy-950 transition-colors"
        >
          Copy 06:00 AM Brief
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-1">
        <div className="bg-white/50 p-2 rounded-xl border border-slate-100">
          <p className="text-[10px] text-slate-500 font-bold uppercase">Empty Posts</p>
          <p className="text-sm font-bold text-navy-900">{emptyPosts}</p>
        </div>
        <div className="bg-white/50 p-2 rounded-xl border border-slate-100">
          <p className="text-[10px] text-slate-500 font-bold uppercase">Overdue</p>
          <p className="text-sm font-bold text-navy-900">{overdueAmount > 1000000 ? (overdueAmount/1000000).toFixed(1) + 'M' : overdueAmount.toLocaleString()}</p>
        </div>
        <div className="bg-white/50 p-2 rounded-xl border border-slate-100">
          <p className="text-[10px] text-slate-500 font-bold uppercase">OT Risk</p>
          <p className="text-sm font-bold text-navy-900">{totalRisk > 0 ? "Active" : "Clear"}</p>
        </div>
      </div>
      <p className={`text-xs font-medium ${riskBadgeClass} mt-2 rounded px-2 py-1 ${riskBadgeClass}`}>
        Total Risk: UGX {totalRisk.toLocaleString()}
      </p>
    </div>
  );
};