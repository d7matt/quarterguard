export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function genesisHash(companyId: string, deviceId: string): Promise<string> {
  return sha256Hex(`askari-genesis-v1|${companyId}|${deviceId}`);
}

export function eventHashOf(fields: (string | number | boolean | null)[]): Promise<string> {
  return sha256Hex(fields.map((f) => (f === null ? "" : String(f))).join("|"));
}