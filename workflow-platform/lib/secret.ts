import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Where the database and generated secret live. On Railway, attach a volume: its mount path is used automatically.
export const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(process.cwd(), "data");

let cached: string | null = null;

/** Secret for signing sessions and encrypting credentials. */
export function getAppSecret(): string {
  if (cached) return cached;
  if (process.env.APP_SECRET) return (cached = process.env.APP_SECRET);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, ".secret");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return (cached = fs.readFileSync(file, "utf8").trim());
}

export function sessionToken(): string {
  return crypto
    .createHmac("sha256", getAppSecret())
    .update("session:" + (process.env.APP_PASSWORD ?? ""))
    .digest("hex");
}

export function authEnabled(): boolean {
  return !!process.env.APP_PASSWORD;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function key(): Buffer {
  return crypto.createHash("sha256").update("cred:" + getAppSecret()).digest();
}

export function encrypt(data: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

export function decrypt<T = any>(payload: string): T {
  const [iv, tag, enc] = payload.split(".").map((s) => Buffer.from(s, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8"));
}
