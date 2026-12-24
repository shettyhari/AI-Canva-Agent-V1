// Stores API keys encrypted (AES-256-GCM). Keys are written by the Settings page,
// read only on the server, and never sent back to the browser in full.
//
// The encryption key comes from the MASTER_KEY environment variable (32 random bytes, base64).
// On a computer without that variable, one is created in data/master.key the first time it is needed.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const NS = "secrets";

export function createSecrets(storage, { masterKeyB64 = null } = {}) {
  let cached = null;

  async function master() {
    if (cached) return cached;
    if (masterKeyB64) {
      const k = Buffer.from(masterKeyB64, "base64");
      if (k.length !== 32) throw new Error("MASTER_KEY must be 32 random bytes, base64-encoded.");
      cached = k;
      return cached;
    }
    if (storage.mode === "hosted") {
      throw new Error("MASTER_KEY is not set. Add it in the hosting settings, then try again.");
    }
    const file = path.join(storage.dataDir, "master.key");
    if (!fs.existsSync(file)) {
      fs.mkdirSync(storage.dataDir, { recursive: true });
      fs.writeFileSync(file, crypto.randomBytes(32).toString("base64"), { mode: 0o600 });
    }
    cached = Buffer.from(fs.readFileSync(file, "utf8"), "base64");
    return cached;
  }

  async function encrypt(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", await master(), iv);
    const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return { iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
  }

  async function decrypt(box) {
    const d = crypto.createDecipheriv("aes-256-gcm", await master(), Buffer.from(box.iv, "base64"));
    d.setAuthTag(Buffer.from(box.tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8");
  }

  return {
    async setKey(provider, key) {
      await storage.setDoc(NS, provider, await encrypt(key.trim()), { secret: true });
    },
    async clearKey(provider) {
      await storage.delDoc(NS, provider);
    },
    async getKey(provider) {
      const box = await storage.getDoc(NS, provider);
      return box ? decrypt(box) : null;
    },
    // What the Settings page may show: whether a key exists and its last 4 characters.
    async status(provider) {
      const box = await storage.getDoc(NS, provider);
      if (!box) return { saved: false };
      try {
        const key = await decrypt(box);
        return { saved: true, hint: "…" + key.slice(-4) };
      } catch (_) {
        // Saved with a different MASTER_KEY: the key cannot be read, so ask for it again.
        return { saved: true, hint: "unreadable: save it again", unreadable: true };
      }
    },
  };
}
