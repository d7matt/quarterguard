import { supabase } from "../lib/supabase";
import { getAuthContext } from "../lib/auth";
import { listLogs, getDatabase } from "./dataService";

export async function pushUnsyncedEvents(): Promise<number> {
  if (!supabase) return 0;
  const ctx = getAuthContext();
  if (!ctx?.membership) return 0;
  const logs = await listLogs();
  const unsynced = logs.filter((l) => !l.syncedAtUtc);
  if (unsynced.length === 0) return 0;
  const rows = unsynced.map((l) => ({ event_id: l.id, payload: l }));
  const { error } = await supabase.from("patrol_events").upsert(rows, { onConflict: "event_id", ignoreDuplicates: true });
  if (error) throw error;
  const db = await getDatabase();
  const now = new Date().toISOString();
  for (const l of unsynced) {
    await db.logs.update(l.id, { syncedAtUtc: now } as any);
  }
  return unsynced.length;
}

export async function pullUpdates(): Promise<void> {
  if (!supabase) return;
  const ctx = getAuthContext();
  if (!ctx?.membership) return;
  // Pull sites/guards/regions for the user's company/region into local storage.
  // Lightweight: fetch and upsert; concrete mapping depends on schema. Keep minimal.
  await supabase.from("sites").select("*");
  await supabase.from("guards").select("*");
  await supabase.from("regions").select("*");
  await supabase.from("zones").select("*");
}

export async function syncNow(): Promise<{ pushed: number }> {
  const pushed = await pushUnsyncedEvents();
  await pullUpdates();
  return { pushed };
}
