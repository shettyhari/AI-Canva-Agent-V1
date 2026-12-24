// Accounts and sign-in: email and password (scrypt), HttpOnly session cookies, admin and member roles,
// the first person to open the app creates the admin, and throttling of failed sign-ins.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SESSION_HOURS = 12;
const MIN_PASSWORD = 10;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

export function createAuth(dataDir, { cookieSecure = false, log = console.log } = {}) {
  const usersFile = path.join(dataDir, "users.json");
  const sessions = new Map(); // token -> { userId, expires }
  const fails = new Map(); // "email|ip" -> { count, lockedUntil }

  function loadUsers() {
    return fs.existsSync(usersFile) ? JSON.parse(fs.readFileSync(usersFile, "utf8")).users : [];
  }
  function saveUsers(users) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(usersFile, JSON.stringify({ users }, null, 2), { mode: 0o600 });
  }


  const N = 16384;
  const scryptOpts = { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    const h = crypto.scryptSync(pw, salt, 64, scryptOpts);
    return `scrypt$${salt.toString("base64")}$${h.toString("base64")}`;
  }
  function checkPassword(pw, stored) {
    const [, s, h] = stored.split("$");
    const calc = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64, scryptOpts);
    return crypto.timingSafeEqual(calc, Buffer.from(h, "base64"));
  }
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChange: !!u.mustChange, disabled: !!u.disabled, createdAt: u.createdAt });
  const normEmail = (e) => String(e || "").trim().toLowerCase().slice(0, 200);
  const tempPassword = () => crypto.randomBytes(9).toString("base64url");

  function newSession(userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(token, { userId, expires: Date.now() + SESSION_HOURS * 3600e3 });
    return token;
  }
  function cookieFor(token, maxAge) {
    return `acanva_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cookieSecure ? "; Secure" : ""}`;
  }

  function tokenFrom(req) {
    const raw = req.headers.cookie || "";
    const m = /(?:^|;\s*)acanva_session=([A-Za-z0-9_-]{20,})/.exec(raw);
    return m ? m[1] : null;
  }

  return {
    needsSetup: () => loadUsers().length === 0,
    publicUser,
    // The signed-in user for a request, or null.
    userFrom(req) {
      const token = tokenFrom(req);
      const s = token && sessions.get(token);
      if (!s || s.expires < Date.now()) { if (token) sessions.delete(token); return null; }
      const u = loadUsers().find((x) => x.id === s.userId);
      return u && !u.disabled ? u : null;
    },
    tokenFrom,
    logoutCookie: () => cookieFor("", 0),

    // Creates the first admin. Only possible while there are no accounts.
    setup({ email, name, password }) {
      if (loadUsers().length) throw authError(409, "Setup is already complete. Sign in instead.");
      const user = addUser({ email, name, role: "admin", password });
      const token = newSession(user.id);
      return { user: publicUser(user), cookie: cookieFor(token, SESSION_HOURS * 3600) };
    },

    login({ email, password, ip }) {
      const e = normEmail(email);
      const key = `${e}|${ip}`;
      const f = fails.get(key);
      if (f && f.lockedUntil > Date.now()) throw authError(429, `Too many attempts. Try again in ${Math.ceil((f.lockedUntil - Date.now()) / 60000)} minutes.`);
      const u = loadUsers().find((x) => x.email === e);
      const ok = u && !u.disabled && checkPassword(String(password || ""), u.password);
      if (!ok) {
        const n = (f?.count || 0) + 1;
        fails.set(key, { count: n, lockedUntil: n >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0 });
        throw authError(401, "Email or password is not right.");
      }
      fails.delete(key);
      const token = newSession(u.id);
      return { user: publicUser(u), cookie: cookieFor(token, SESSION_HOURS * 3600) };
    },

    logout(req) {
      const t = tokenFrom(req);
      if (t) sessions.delete(t);
    },

    changeOwnPassword(user, { current, next }) {
      const users = loadUsers();
      const u = users.find((x) => x.id === user.id);
      if (!checkPassword(String(current || ""), u.password)) throw authError(401, "The current password is not right.");
      setPassword(u, next, users);
      u.mustChange = false;
      saveUsers(users);
      return publicUser(u);
    },

    // Admin: add a member with a temporary password, shown once.
    addMember(email, name, role) {
      const pw = tempPassword();
      const user = addUser({ email, name, role: role === "admin" ? "admin" : "member", password: pw, mustChange: true });
      return { user: publicUser(user), tempPassword: pw };
    },

    listUsers: () => loadUsers().map(publicUser),

    // Admin: change role, disable/enable, or reset password (returns a new temporary password).
    updateUser(id, patch, actor) {
      const users = loadUsers();
      const u = users.find((x) => x.id === id);
      if (!u) throw authError(404, "No such user.");
      if (u.id === actor.id && (patch.disabled === true || patch.role === "member")) {
        throw authError(400, "You cannot disable or demote your own account.");
      }
      if (patch.role === "admin" || patch.role === "member") u.role = patch.role;
      if (typeof patch.disabled === "boolean") u.disabled = patch.disabled;
      let tempPw = null;
      if (patch.resetPassword) {
        tempPw = tempPassword();
        setPassword(u, tempPw, users);
        u.mustChange = true;
        for (const [t, s] of sessions) if (s.userId === u.id) sessions.delete(t);
      }
      if (u.disabled) for (const [t, s] of sessions) if (s.userId === u.id) sessions.delete(t);
      saveUsers(users);
      return { user: publicUser(u), tempPassword: tempPw };
    },
  };

  function setPassword(u, pw, users) {
    if (String(pw || "").length < MIN_PASSWORD) throw authError(400, `Use at least ${MIN_PASSWORD} characters.`);
    u.password = hashPassword(String(pw));
    return users;
  }

  function addUser({ email, name, role, password, mustChange = false }) {
    const e = normEmail(email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw authError(400, "Enter a valid email address.");
    const users = loadUsers();
    if (users.some((x) => x.email === e)) throw authError(409, "That email already has an account.");
    const u = {
      id: crypto.randomBytes(8).toString("hex"),
      email: e,
      name: String(name || e.split("@")[0]).trim().slice(0, 80),
      role,
      password: null,
      mustChange,
      disabled: false,
      createdAt: new Date().toISOString(),
    };
    setPassword(u, password, users);
    users.push(u);
    saveUsers(users);
    return u;
  }
}

export function authError(status, message) {
  return Object.assign(new Error(message), { status });
}
