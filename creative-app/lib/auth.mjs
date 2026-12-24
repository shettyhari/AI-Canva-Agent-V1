// Accounts and sign-in: email and password (scrypt), HttpOnly session cookies, admin and member roles.
// The first person to open the app creates the admin. Failed sign-ins are throttled.
import crypto from "node:crypto";

const SESSION_HOURS = 12;
const MIN_PASSWORD = 10;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const N = 16384;
const scryptOpts = { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function createAuth(storage, { cookieSecure = false } = {}) {
  const fails = new Map(); // "email|ip" -> { count, lockedUntil }  (per running instance)

  async function loadUsers() {
    const doc = await storage.getDoc("auth", "users");
    return doc ? doc.users : [];
  }
  async function saveUsers(users) {
    await storage.setDoc("auth", "users", { users }, { secret: true });
  }

  const hashPassword = (pw) => {
    const salt = crypto.randomBytes(16);
    const h = crypto.scryptSync(pw, salt, 64, scryptOpts);
    return `scrypt$${salt.toString("base64")}$${h.toString("base64")}`;
  };
  const checkPassword = (pw, stored) => {
    const [, s, h] = stored.split("$");
    const calc = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64, scryptOpts);
    return crypto.timingSafeEqual(calc, Buffer.from(h, "base64"));
  };
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChange: !!u.mustChange, disabled: !!u.disabled, createdAt: u.createdAt });
  const normEmail = (e) => String(e || "").trim().toLowerCase().slice(0, 200);
  const tempPassword = () => crypto.randomBytes(9).toString("base64url");

  function setPasswordOn(u, pw) {
    if (String(pw || "").length < MIN_PASSWORD) throw authError(400, `Use at least ${MIN_PASSWORD} characters.`);
    u.password = hashPassword(String(pw));
  }

  async function addUser({ email, name, role, password, mustChange = false }) {
    const e = normEmail(email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw authError(400, "Enter a valid email address.");
    const users = await loadUsers();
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
    setPasswordOn(u, password);
    users.push(u);
    await saveUsers(users);
    return u;
  }

  async function newSession(userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    await storage.setDoc("sessions", token, { userId, expires: Date.now() + SESSION_HOURS * 3600e3 });
    return token;
  }
  const cookieFor = (token, maxAge) =>
    `acanva_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cookieSecure ? "; Secure" : ""}`;

  function tokenFrom(req) {
    const m = /(?:^|;\s*)acanva_session=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || "");
    return m ? m[1] : null;
  }

  async function revokeSessionsOf(userId) {
    for (const { key, value } of await storage.listDocs("sessions")) {
      if (value.userId === userId) await storage.delDoc("sessions", key);
    }
  }

  return {
    publicUser,
    tokenFrom,
    logoutCookie: () => cookieFor("", 0),

    async needsSetup() {
      return (await loadUsers()).length === 0;
    },

    // The signed-in user for a request, or null.
    async userFrom(req) {
      const token = tokenFrom(req);
      if (!token) return null;
      const s = await storage.getDoc("sessions", token);
      if (!s) return null;
      if (s.expires < Date.now()) {
        await storage.delDoc("sessions", token);
        return null;
      }
      const u = (await loadUsers()).find((x) => x.id === s.userId);
      return u && !u.disabled ? u : null;
    },

    // Creates the first admin. Only possible while there are no accounts.
    async setup({ email, name, password }) {
      if ((await loadUsers()).length) throw authError(409, "Setup is already complete. Sign in instead.");
      const user = await addUser({ email, name, role: "admin", password });
      const token = await newSession(user.id);
      return { user: publicUser(user), cookie: cookieFor(token, SESSION_HOURS * 3600) };
    },

    async login({ email, password, ip }) {
      const e = normEmail(email);
      const key = `${e}|${ip}`;
      const f = fails.get(key);
      if (f && f.lockedUntil > Date.now()) {
        throw authError(429, `Too many attempts. Try again in ${Math.ceil((f.lockedUntil - Date.now()) / 60000)} minutes.`);
      }
      const u = (await loadUsers()).find((x) => x.email === e);
      const ok = u && !u.disabled && checkPassword(String(password || ""), u.password);
      if (!ok) {
        const n = (f?.count || 0) + 1;
        fails.set(key, { count: n, lockedUntil: n >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0 });
        throw authError(401, "Email or password is not right.");
      }
      fails.delete(key);
      const token = await newSession(u.id);
      return { user: publicUser(u), cookie: cookieFor(token, SESSION_HOURS * 3600) };
    },

    async logout(req) {
      const t = tokenFrom(req);
      if (t) await storage.delDoc("sessions", t);
    },

    async changeOwnPassword(user, { current, next }) {
      const users = await loadUsers();
      const u = users.find((x) => x.id === user.id);
      if (!checkPassword(String(current || ""), u.password)) throw authError(401, "The current password is not right.");
      setPasswordOn(u, next);
      u.mustChange = false;
      await saveUsers(users);
      return publicUser(u);
    },

    // Admin: add a member with a temporary password, shown once.
    async addMember(email, name, role) {
      const pw = tempPassword();
      const user = await addUser({ email, name, role: role === "admin" ? "admin" : "member", password: pw, mustChange: true });
      return { user: publicUser(user), tempPassword: pw };
    },

    async listUsers() {
      return (await loadUsers()).map(publicUser);
    },

    // Admin: change role, disable/enable, or reset password (returns a new temporary password).
    async updateUser(id, patch, actor) {
      const users = await loadUsers();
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
        setPasswordOn(u, tempPw);
        u.mustChange = true;
      }
      if (u.disabled || patch.resetPassword) await revokeSessionsOf(u.id);
      await saveUsers(users);
      return { user: publicUser(u), tempPassword: tempPw };
    },
  };
}
