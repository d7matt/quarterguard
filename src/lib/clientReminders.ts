import { getDatabase } from "../storage/db";
import { formatKampalaDate } from "./time";

export interface ClientContract {
    id: string;
    clientId: string;
    renewalDate: string;
}

export async function checkProactiveReminders(clientId: string): Promise<string[]> {
    const db = await getDatabase();
    const reminders: string[] = [];
    const now = new Date();
    
    // Renewal Check (30 days)
    const contract = await db.clientContracts.where('clientId').equals(clientId).first();
    if (contract && contract.renewalDate) {
        const renewal = new Date(contract.renewalDate);
        const diffDays = Math.ceil((renewal.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0 && diffDays <= 30) {
            reminders.push(`Contract renewal due in ${diffDays} days (${contract.renewalDate})`);
        }
    }

    // Invoice Check (DUE/OVERDUE)
    const invoices = await db.clientInvoices.where('clientId').equals(clientId).toArray();
    const overdue = invoices.filter(i => i.status === 'OVERDUE');
    if (overdue.length > 0) {
        reminders.push(`You have ${overdue.length} overdue invoice(s). Please settle to maintain service.`);
    }

    // Standby Relief Check (assigned today in EAT)
    const roster = await db.rosterAssignments.where('shiftDate').equals(formatKampalaDate(now)).toArray();
    const clientSites = await db.sites.where('clientId').equals(clientId).toArray();
    const clientSiteIds = clientSites.map(s => s.id);
    const standbyAssignments = roster.filter(r => clientSiteIds.includes(r.siteId) && r.standbyGuardId);
    if (standbyAssignments.length > 0) {
        reminders.push(`Standby relief guard assigned to your site(s) for the current shift.`);
    }
    
    return reminders;
}
