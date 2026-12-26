import Dexie, { type Table } from "dexie";

const DB_NAME = "zamu_device_keystore";

class ZamuKeystore extends Dexie {
  keys!: Table<{ id: string; privateKey: CryptoKey; publicKeyB64: string; createdAt: string }, string>;
  constructor() {
    super(DB_NAME);
    this.version(1).stores({ keys: "id" });
  }
}

let instance: ZamuKeystore | null = null;
async function getKeystore(): Promise<ZamuKeystore> {
  if (!instance) {
    instance = new ZamuKeystore();
    await instance.open();
  }
  return instance;
}

const KEY_ID = "device-keypair";

/** Get or create the persistent ECDSA P-256 keypair. Always reuses the same. */
export async function getOrCreateDeviceKeypair(): Promise<{ privateKey: CryptoKey; publicKeyB64: string }> {
  const db = await getKeystore();
  const existing = await db.keys.get(KEY_ID);
  if (existing) {
    return { privateKey: existing.privateKey, publicKeyB64: existing.publicKeyB64 };
  }
  if (typeof crypto.subtle === "undefined") throw new Error("Web Crypto API not available.");
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false, // non-extractable
    ["sign", "verify"],
  );
  const exported = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  const publicKeyB64 = btoa(String.fromCharCode(...Array.from(new Uint8Array(exported))));
  await db.keys.put({ id: KEY_ID, privateKey: keyPair.privateKey, publicKeyB64, createdAt: new Date().toISOString() });
  return { privateKey: keyPair.privateKey, publicKeyB64 };
}
