// Stores API keys encrypted on disk (AES-256-GCM). Keys are written by the Settings page,
// read only on the server, and never sent back to the browser in full.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function createSecrets(dataDir) {
  const masterFile = path.join(dataDir, "master.key");
  const keysFile = path.join(dataDir, "keys.enc.json");

  function master() {
    if (!fs.existsSync(masterFile)) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(masterFile, crypto.randomBytes(32).toString("base64"), { mode: 0o600 });
    }
    return Buffer.from(fs.readFileSync(masterFile, "utf8"), "base64");
  }

  function encrypt(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", master(), iv);
    const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return { iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
  }

  function decrypt(box) {
    const d = crypto.createDecipheriv("aes-256-gcm", master(), Buffer.from(box.iv, "base64"));
    d.setAuthTag(Buffer.from(box.tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8");
  }

  function load() {
    return fs.existsSync(keysFile) ? JSON.parse(fs.readFileSync(keysFile, "utf8")) : {};
  }

  function save(all) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(keysFile, JSON.stringify(all, null, 2), { mode: 0o600 });
  }

  return {
    setKey(provider, key) {
      const all = load();
      all[provider] = encrypt(key.trim());
      save(all);
    },
    clearKey(provider) {
      const all = load();
      delete all[provider];
      save(all);
    },
    getKey(provider) {
      const box = load()[provider];
      return box ? decrypt(box) : null;
    },
    // What the Settings page may show: whether a key exists and its last 4 characters.
    status(provider) {
      const box = load()[provider];
      if (!box) return { saved: false };
      const key = decrypt(box);
      return { saved: true, hint: "…" + key.slice(-4) };
    },
  };
}
