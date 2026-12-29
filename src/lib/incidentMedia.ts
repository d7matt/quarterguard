/**
 * Helper to upload incident photo evidence to Supabase Storage.
 * Bucket: "incident-photos"
 * Fails gracefully (returns undefined) when offline, unauthenticated, or if
 * the bucket is not yet provisioned, so saving incidents on-device never blocks.
 */

import { supabase } from "./supabase";
import { getAuthContext, isSupabaseAuthenticated } from "./auth";

export const INCIDENT_PHOTOS_BUCKET = "incident-photos";

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(",");
    if (parts.length !== 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch?.[1] ?? "image/jpeg";
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export async function uploadIncidentPhoto(
  photoDataUrl: string,
  incidentId: string,
): Promise<string | undefined> {
  if (!photoDataUrl || !supabase || !isSupabaseAuthenticated()) return undefined;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return undefined;

  const blob = dataUrlToBlob(photoDataUrl);
  if (!blob) return undefined;

  const companyId = getAuthContext()?.membership?.companyId || "default";
  const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
  const path = `${companyId}/${incidentId}.${ext}`;

  try {
    const { error } = await supabase.storage
      .from(INCIDENT_PHOTOS_BUCKET)
      .upload(path, blob, { contentType: blob.type, upsert: true });
    if (error) return undefined;
    // H5: Store the durable storage object path (never a 1-hour expiring signed URL).
    return path;
  } catch {
    return undefined;
  }
}

/**
 * Generates a fresh short-lived signed URL when viewing an incident photo.
 * If given a data URL or full http(s) URL, returns it directly.
 */
export async function getIncidentPhotoSignedUrl(
  photoPath: string | undefined,
  expiresInSeconds = 3600,
): Promise<string | undefined> {
  if (!photoPath) return undefined;
  if (photoPath.startsWith("data:") || /^https?:\/\//i.test(photoPath)) {
    return photoPath;
  }
  if (!supabase || !isSupabaseAuthenticated()) return undefined;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return undefined;
  try {
    const { data, error } = await supabase.storage
      .from(INCIDENT_PHOTOS_BUCKET)
      .createSignedUrl(photoPath, expiresInSeconds);
    if (error) return undefined;
    return data?.signedUrl || undefined;
  } catch {
    return undefined;
  }
}
