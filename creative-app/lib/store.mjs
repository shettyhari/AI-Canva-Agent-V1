// Where the app keeps its records and files.
//
// Two backends with the same interface:
//   - disk:   data/ folder next to the app (used when DATABASE_URL is not set; good for one computer)
//   - hosted: one Postgres database (set DATABASE_URL). Needed on Vercel, whose disk is wiped
//             between requests. Files are stored in the database as bytes, so they stay private.
//
// docs: small JSON records, grouped by namespace.   files: binary files (photos, PPTX), by path.

import fs from "node:fs";
import path from "node:path";

const SAFE_NS = /^[a-z][a-z0-9-]{0,40}$/;
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/;

export async function createStorage({ dataDir, databaseUrl = null, pool = null } = {}) {
  if (databaseUrl || pool) {
    const p = pool || (await makePool(databaseUrl));
    await p.query(`create table if not exists app_docs (ns text not null, k text not null, v jsonb not null, primary key (ns, k))`);
    await p.query(`create table if not exists app_files (path text primary key, content_type text not null, data bytea not null)`);
    return hostedStorage(p);
  }
  if (!dataDir) throw new Error("Storage needs a data folder or a database.");
  return diskStorage(dataDir);
}

async function makePool(connectionString) {
  const { default: pg } = await import("pg");
  return new pg.Pool({ connectionString, max: 3 });
}

function checkNs(ns) {
  if (!SAFE_NS.test(ns)) throw new Error("Bad storage name: " + ns);
}
function checkPath(p) {
  if (!SAFE_PATH.test(p) || p.includes("..")) throw new Error("Bad file path: " + p);
}

function diskStorage(dataDir) {
  const docDir = (ns) => {
    checkNs(ns);
    return path.join(dataDir, "docs", ns);
  };
  const docFile = (ns, key) => path.join(docDir(ns), encodeURIComponent(key) + ".json");
  const fileOf = (p) => {
    checkPath(p);
    return path.join(dataDir, "files", ...p.split("/"));
  };
  return {
    mode: "disk",
    dataDir,
    async getDoc(ns, key) {
      const f = docFile(ns, key);
      return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    },
    async setDoc(ns, key, value, { secret = false } = {}) {
      const f = docFile(ns, key);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify(value, null, 2), secret ? { mode: 0o600 } : undefined);
    },
    async delDoc(ns, key) {
      fs.rmSync(docFile(ns, key), { force: true });
    },
    async listDocs(ns) {
      const d = docDir(ns);
      if (!fs.existsSync(d)) return [];
      return fs.readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => {
        const key = decodeURIComponent(f.slice(0, -5));
        return { key, value: JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) };
      });
    },
    async putFile(p, bytes) {
      const f = fileOf(p);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, bytes);
    },
    async getFile(p) {
      const f = fileOf(p);
      return fs.existsSync(f) ? fs.readFileSync(f) : null;
    },
    async hasFile(p) {
      return fs.existsSync(fileOf(p));
    },
    async delFiles(prefix) {
      checkPath(prefix.replace(/\/$/, ""));
      fs.rmSync(fileOf(prefix.replace(/\/$/, "")), { recursive: true, force: true });
    },
  };
}

function hostedStorage(pool) {
  return {
    mode: "hosted",
    async getDoc(ns, key) {
      checkNs(ns);
      const r = await pool.query("select v from app_docs where ns = $1 and k = $2", [ns, key]);
      return r.rows[0] ? r.rows[0].v : null;
    },
    async setDoc(ns, key, value) {
      checkNs(ns);
      await pool.query(
        "insert into app_docs (ns, k, v) values ($1, $2, $3) on conflict (ns, k) do update set v = excluded.v",
        [ns, key, JSON.stringify(value)]
      );
    },
    async delDoc(ns, key) {
      checkNs(ns);
      await pool.query("delete from app_docs where ns = $1 and k = $2", [ns, key]);
    },
    async listDocs(ns) {
      checkNs(ns);
      const r = await pool.query("select k, v from app_docs where ns = $1 order by k", [ns]);
      return r.rows.map((row) => ({ key: row.k, value: row.v }));
    },
    async putFile(p, bytes, contentType = "application/octet-stream") {
      checkPath(p);
      await pool.query(
        "insert into app_files (path, content_type, data) values ($1, $2, $3) on conflict (path) do update set data = excluded.data, content_type = excluded.content_type",
        [p, contentType, bytes]
      );
    },
    async getFile(p) {
      checkPath(p);
      const r = await pool.query("select data from app_files where path = $1", [p]);
      return r.rows[0] ? Buffer.from(r.rows[0].data) : null;
    },
    async hasFile(p) {
      checkPath(p);
      const r = await pool.query("select 1 from app_files where path = $1", [p]);
      return r.rowCount > 0;
    },
    async delFiles(prefix) {
      const base = prefix.replace(/\/$/, "");
      checkPath(base);
      await pool.query("delete from app_files where path = $1 or path like $2", [base, base + "/%"]);
    },
  };
}
