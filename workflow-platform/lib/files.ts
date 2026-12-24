import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./secret";

// Images and other files made by workflows (AI images, designs). Saved next to the database
// and served at /api/files/<name>. Names are long random strings, so links can't be guessed.

export const FILES_DIR = path.join(DATA_DIR, "files");
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg" };
export const MIME: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
export const FILE_NAME = /^[a-f0-9]{32}\.(png|jpg|webp|gif|svg)$/;
const MAX_BYTES = 25 * 1024 * 1024;

export interface StoredFile { fileName: string; imageUrl: string; mimeType: string; bytes: number }

/** Public address of the app: APP_URL when deployed, else this machine. */
export function baseUrl(): string {
  // Railway sets RAILWAY_PUBLIC_DOMAIN once a domain is generated, so links work even without APP_URL.
  const railway = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "";
  return (process.env.APP_URL || railway || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
}

export function saveFile(buf: Buffer, mimeType: string): StoredFile {
  const ext = EXT[mimeType] ?? "png";
  const fileName = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
  fs.mkdirSync(FILES_DIR, { recursive: true });
  fs.writeFileSync(path.join(FILES_DIR, fileName), buf);
  return { fileName, imageUrl: `${baseUrl()}/api/files/${fileName}`, mimeType: MIME[ext] ?? mimeType, bytes: buf.length };
}

/** The bytes of an image given as one of our links, a data: URL or any web link. */
export async function loadImage(src: string): Promise<{ buf: Buffer; mimeType: string }> {
  const s = String(src ?? "").trim();
  if (!s) throw new Error("No image given. Put an image link (e.g. {{ $json.imageUrl }}) in the image field.");
  const data = s.match(/^data:([^;,]+);base64,(.*)$/s);
  if (data) return { buf: Buffer.from(data[2], "base64"), mimeType: data[1] };
  // One of ours: read it from disk (works even when the app is only on localhost).
  const own = s.match(/\/api\/files\/([a-f0-9]{32}\.[a-z]+)(?:\?.*)?$/);
  if (own && FILE_NAME.test(own[1])) {
    const file = path.join(FILES_DIR, own[1]);
    if (fs.existsSync(file)) return { buf: fs.readFileSync(file), mimeType: MIME[own[1].split(".").pop()!] };
  }
  if (!/^https?:\/\//i.test(s)) throw new Error(`"${s.slice(0, 80)}" is not an image link.`);
  const res = await fetch(s, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Could not download the image (HTTP ${res.status}) from ${s.slice(0, 100)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error("The image is larger than 25 MB.");
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  return { buf, mimeType: type.startsWith("image/") ? type : sniff(buf) };
}

export const toDataUrl = (f: { buf: Buffer; mimeType: string }) => `data:${f.mimeType};base64,${f.buf.toString("base64")}`;

function sniff(buf: Buffer): string {
  if (buf[0] === 0x89 && buf[1] === 0x50) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  if (buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 3).toString() === "GIF") return "image/gif";
  return "application/octet-stream";
}

/** True when other services on the internet can open our file links. */
export const linksArePublic = () => !/\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(baseUrl());
