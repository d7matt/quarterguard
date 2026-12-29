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

    const { data, error: signErr } = await supabase.storage
      .from(INCIDENT_PHOTOS_BUCKET)
      .createSignedUrl(path, 3600);
    if (signErr) return path;
    return data?.signedUrl || path;
  } catch {
    return undefined;
  }
}
