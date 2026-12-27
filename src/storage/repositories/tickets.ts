import { getDatabase } from "../db";
import type { ClientTicket } from "../../types/domain";

export async function listClientTickets(): Promise<ClientTicket[]> {
  const db = await getDatabase();
  return db.clientTickets.toArray();
}

export async function saveClientTicket(ticket: ClientTicket): Promise<void> {
  const db = await getDatabase();
  await db.clientTickets.put({ ...ticket, syncedAtUtc: null });
}

export async function updateClientTicket(id: string, updates: Partial<ClientTicket>): Promise<void> {
  const db = await getDatabase();
  await db.clientTickets.update(id, updates);
}
