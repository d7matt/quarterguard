import { getDatabase } from "../db";
import type { PublishedClientEvent, ClientNotification } from "../../types/domain";

export async function publishEvent(event: Omit<PublishedClientEvent, "id">): Promise<string> {
  const db = await getDatabase();
  const id = `pub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const newEvent: PublishedClientEvent = {
    ...event,
    id,
  };
  await db.publishedClientEvents.add(newEvent);
  return id;
}

export async function listPublishedEvents(clientId?: string): Promise<PublishedClientEvent[]> {
  const db = await getDatabase();
  if (clientId) {
    return await db.publishedClientEvents.where("clientId").equals(clientId).toArray();
  }
  return await db.publishedClientEvents.toArray();
}

export async function createNotification(notification: Omit<ClientNotification, "id" | "createdAtUtc" | "status">): Promise<string> {
  const db = await getDatabase();
  const id = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const newNotif: ClientNotification = {
    ...notification,
    id,
    createdAtUtc: new Date().toISOString(),
    status: "UNREAD",
  };
  await db.clientNotifications.add(newNotif);
  return id;
}

export async function listNotifications(clientId: string): Promise<ClientNotification[]> {
  const db = await getDatabase();
  return await db.clientNotifications.where("clientId").equals(clientId).toArray();
}

export async function acknowledgeNotification(id: string): Promise<void> {
  const db = await getDatabase();
  await db.clientNotifications.update(id, {
    status: "READ",
    acknowledgedAtUtc: new Date().toISOString(),
  });
}
