// Calls the Python steps (PPTX export, image info, text reading, text removal).
//
// If PY_SERVICE_URL is set, the steps run in the Python service (service/server.py) over HTTP,
// which is how the app runs on Vercel. Otherwise they run on this computer with the local `python`,
// which is how the app runs locally.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const IMAGE_TOOLS = path.join(here, "image_tools.py");
const EXPORTER = path.join(here, "..", "export_pptx.py");
const TIMEOUT = 120000;

export function createPyClient({ url = null, token = null, fetchImpl = fetch } = {}) {
  if (url) return serviceClient(url.replace(/\/+$/, ""), token, fetchImpl);
  return localClient();
}

function serviceClient(base, token, fetchImpl) {
  if (!token) throw new Error("PY_SERVICE_TOKEN is not set, so the app cannot call the Python service.");
  const call = async (route, { body, json = false, type = "application/octet-stream" }) => {
    let r;
    try {
      r = await fetchImpl(base + route, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": json ? "application/json" : type },
        body: json ? JSON.stringify(body) : body,
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (err) {
      throw new Error("The Python service could not be reached: " + err.message);
    }
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      throw new Error(detail.error || `The Python service answered ${r.status}.`);
    }
    return r;
  };
  return {
    mode: "service",
    async info(bytes) {
      return (await (await call("/info", { body: bytes })).json());
    },
    async vision(bytes) {
      return Buffer.from(await (await call("/vision", { body: bytes })).arrayBuffer());
    },
    async clean(bytes, boxes) {
      const body = { image: Buffer.from(bytes).toString("base64"), boxes };
      return Buffer.from(await (await call("/clean", { body, json: true })).arrayBuffer());
    },
    async pptx(job, background) {
      const body = { job, background: background ? Buffer.from(background).toString("base64") : null };
      return Buffer.from(await (await call("/pptx", { body, json: true })).arrayBuffer());
    },
  };
}

function localClient() {
  const work = () => {
    const dir = path.join(os.tmpdir(), "acanva-py-" + crypto.randomBytes(6).toString("hex"));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  const run = (script, args) =>
    new Promise((resolve, reject) => {
      execFile("python", [script, ...args], { timeout: TIMEOUT, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message).trim().slice(0, 300)));
        resolve(stdout.trim().split("\n").pop());
      });
    });
  const withDir = async (fn) => {
    const dir = work();
    try {
      return await fn(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  return {
    mode: "local",
    info(bytes) {
      return withDir(async (dir) => {
        const src = path.join(dir, "in.bin");
        fs.writeFileSync(src, bytes);
        return JSON.parse(await run(IMAGE_TOOLS, ["info", src]));
      });
    },
    vision(bytes) {
      return withDir(async (dir) => {
        const src = path.join(dir, "in.bin");
        const out = path.join(dir, "vision.jpg");
        fs.writeFileSync(src, bytes);
        await run(IMAGE_TOOLS, ["vision", src, out]);
        return fs.readFileSync(out);
      });
    },
    clean(bytes, boxes) {
      return withDir(async (dir) => {
        const src = path.join(dir, "in.bin");
        const boxFile = path.join(dir, "boxes.json");
        const out = path.join(dir, "clean.png");
        fs.writeFileSync(src, bytes);
        fs.writeFileSync(boxFile, JSON.stringify(boxes));
        await run(IMAGE_TOOLS, ["clean", src, boxFile, out]);
        return fs.readFileSync(out);
      });
    },
    pptx(job, background) {
      return withDir(async (dir) => {
        const j = { ...job, layers: [...(job.layers || [])] };
        if (background) {
          const bg = path.join(dir, "bg.png");
          fs.writeFileSync(bg, background);
          j.layers = j.layers.map((L) => (L.type === "image" ? { ...L, src: bg } : L));
        } else {
          j.layers = j.layers.filter((L) => L.type !== "image");
        }
        const jobFile = path.join(dir, "job.json");
        const out = path.join(dir, "creative.pptx");
        fs.writeFileSync(jobFile, JSON.stringify(j));
        await run(EXPORTER, [jobFile, out]);
        return fs.readFileSync(out);
      });
    },
  };
}
