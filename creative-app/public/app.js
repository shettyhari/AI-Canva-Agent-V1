// AI Canva Agent web app (browser side). Plain JavaScript, no build step.

const view = document.getElementById("view");
const toastEl = document.getElementById("toast");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function toast(msg, isErr = false) {
  toastEl.textContent = msg;
  toastEl.className = "toast" + (isErr ? " err" : "");
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 5000);
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith("/api/auth/")) {
    me = null;
    location.hash = "#/login";
    throw new Error("Your sign-in has ended. Sign in again.");
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Signed-in user (null when signed out). Set at start-up and after sign-in or sign-out.
let me = null;
let setupNeeded = false;

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "");
const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1024) + " KB");

// ---- Router ----------------------------------------------------------------
const routes = [
  [/^#\/?$/, () => dashboard()],
  [/^#\/new$/, () => newCreative()],
  [/^#\/import$/, () => importPage()],
  [/^#\/settings$/, () => settings()],
  [/^#\/account$/, () => account()],
  [/^#\/users$/, () => users()],
  [/^#\/c\/([a-f0-9]{12})$/, (m) => editor(m[1])],
  [/^#\/login$/, () => login()],
  [/^#\/setup$/, () => setup()],
];

async function route() {
  const hash = location.hash || "#/";
  if (setupNeeded && hash !== "#/setup") { location.hash = "#/setup"; return; }
  if (!setupNeeded && !me && hash !== "#/login") { location.hash = "#/login"; return; }
  if (me && (hash === "#/login" || hash === "#/setup")) { location.hash = "#/"; return; }
  const match = routes.map(([re, fn]) => [re.exec(hash), fn]).find(([m]) => m);
  if (!match) { view.innerHTML = `<p class="err">Page not found.</p>`; return; }
  view.innerHTML = `<p class="muted">Loading…</p>`;
  try { await match[1](match[0]); }
  catch (e) { view.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

function renderNav() {
  const nav = document.querySelector("nav");
  if (!me) { nav.innerHTML = ""; return; }
  nav.innerHTML = `
    <a href="#/">Dashboard</a>
    <a href="#/new" class="btn small">New creative</a>
    <a href="#/import">Import</a>
    <a href="#/settings">Settings</a>
    ${me.role === "admin" ? `<a href="#/users">Users</a>` : ""}
    <a href="#/account">${esc(me.name || me.email)}</a>
    <a href="#" id="signout">Sign out</a>`;
  document.getElementById("signout").onclick = async (e) => {
    e.preventDefault();
    await fetch("/api/auth/logout", { method: "POST" });
    me = null;
    location.hash = "#/login";
    renderNav();
    route();
  };
}

async function boot() {
  const st = await (await fetch("/api/auth/status")).json();
  setupNeeded = st.setupNeeded;
  me = st.user;
  renderNav();
  window.addEventListener("hashchange", route);
  route();
}
boot();

// ---- Dashboard -------------------------------------------------------------
async function dashboard() {
  const o = await api("GET", "/api/overview");
  const cards = o.creatives.map((c) => `
    <a class="tile" href="#/c/${c.id}"><div class="card">
      ${c.hasBackground ? `<img class="thumb ${c.format.h > c.format.w ? "tall" : ""}" src="/files/creatives/${c.id}/bg.png" alt="">` : `<div class="thumb"></div>`}
      <div class="title">${esc(c.title)}</div>
      <div class="dim">${esc(c.format.key)} · ${fmtDate(c.updatedAt)}</div>
    </div></a>`).join("") || `<p class="muted">No creatives yet. <a href="#/new">Create the first one</a>.</p>`;

  const bp = o.blueprints.map((b) => `<article class="card"><h3>${esc(b.name)}</h3><p class="dim">${esc(b.file)}</p>
    ${b.error ? `<p class="err">${esc(b.error)}</p>` : ""}<ol class="flow">${b.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></article>`).join("")
    || `<p class="muted">No Make blueprints found.</p>`;

  const tpl = o.templates.map((t) => `<tr><td>${esc(t.name)}</td><td class="muted">${esc(t.description)}</td><td>${t.steps.length}</td></tr>`).join("")
    || `<tr><td colspan="3" class="muted">No design templates found.</td></tr>`;

  const exp = o.exports.filter((e) => e.type === "PPTX").map((e) => `<tr><td>${esc(e.name)}</td><td>${kb(e.size)}</td><td>${fmtDate(e.updated)}</td><td><a href="/${esc(e.file)}">Download</a></td></tr>`).join("")
    || `<tr><td colspan="4" class="muted">No Canva files in exports/ yet.</td></tr>`;

  view.innerHTML = `
    <h1>Dashboard</h1>
    <p class="muted">Generate creatives, edit them, and export editable files for Canva.</p>
    <div class="row"><a class="btn" href="#/new">New creative</a><a class="btn ghost" href="#/import">Import a creative</a><a class="btn ghost" href="#/settings">Settings and API keys</a></div>
    <div class="stats">
      <div class="stat"><b>${o.creatives.length}</b><span>Creatives</span></div>
      <div class="stat"><b>${o.templates.length}</b><span>Design templates</span></div>
      <div class="stat"><b>${o.blueprints.length}</b><span>Make scenarios</span></div>
      <div class="stat"><b>${o.exports.filter((e) => e.type === "PPTX").length}</b><span>Canva files in exports</span></div>
    </div>
    <h2>Creatives</h2>
    <div class="grid">${cards}</div>
    <h2>Make scenarios</h2>
    <div class="grid2">${bp}</div>
    <h2>Design templates</h2>
    <table><thead><tr><th>Template</th><th>What it does</th><th>Steps</th></tr></thead><tbody>${tpl}</tbody></table>
    <h2>Canva files in exports</h2>
    <table><thead><tr><th>File</th><th>Size</th><th>Updated</th><th></th></tr></thead><tbody>${exp}</tbody></table>`;
}

// ---- New creative ----------------------------------------------------------
async function newCreative() {
  const s = await api("GET", "/api/settings");
  const formats = Object.entries(s.formats).map(([k, f]) => `<option value="${k}">${esc(f.label)}</option>`).join("");
  view.innerHTML = `
    <h1>New creative</h1>
    <p class="muted">Describe the advert. The text AI writes the copy; the image AI makes the photo. You can edit everything afterwards.</p>
    <div class="card" style="max-width:640px">
      <label for="topic">What is it about?</label>
      <textarea id="topic" placeholder="e.g. Our new cold brew is back for summer. Iced, not too sweet."></textarea>
      <label for="audience">Audience</label>
      <input id="audience" placeholder="e.g. young professionals in Dubai">
      <label for="offer">Offer or key message (optional)</label>
      <input id="offer" placeholder="e.g. 20% off this week">
      <label for="format">Size</label>
      <select id="format">${formats}</select>
      <label class="row"><input type="checkbox" id="withImage" checked> Generate the photo with ${esc(s.providers.image[s.image.provider].label)}</label>
      <p class="dim">Text provider: ${esc(s.providers.text[s.text.provider].label)} (${esc(s.text.model)}). Image provider: ${esc(s.providers.image[s.image.provider].label)} (${esc(s.image.model)}).</p>
      <div class="row" style="margin-top:14px"><button class="btn" id="go">Generate</button><span id="status" class="muted"></span></div>
    </div>`;
  document.getElementById("go").onclick = async () => {
    const btn = document.getElementById("go");
    const status = document.getElementById("status");
    btn.disabled = true;
    status.textContent = "Writing the copy and making the creative. This can take a minute…";
    try {
      const out = await api("POST", "/api/creatives", {
        topic: document.getElementById("topic").value,
        audience: document.getElementById("audience").value,
        offer: document.getElementById("offer").value,
        format: document.getElementById("format").value,
        withImage: document.getElementById("withImage").checked,
      });
      if (out.imageNote) toast(out.imageNote);
      location.hash = `#/c/${out.creative.id}`;
    } catch (e) {
      status.textContent = "";
      toast(e.message, true);
      btn.disabled = false;
    }
  };
}

// ---- Editor ----------------------------------------------------------------
let doc = null;
let selected = null;
let dirty = false;
let bgImage = null;
let drag = null;
let formats = {};

async function editor(id) {
  const data = await api("GET", `/api/creatives/${id}`);
  doc = data.creative;
  formats = data.formats || {};
  selected = doc.layers.find((l) => l.type === "text")?.id || doc.layers[0]?.id || null;
  dirty = false;
  bgImage = null;
  if (doc.hasBackground) {
    bgImage = new Image();
    bgImage.src = `/files/creatives/${id}/bg.png?v=${Date.now()}`;
    bgImage.onload = redraw;
  }
  view.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:12px">
      <div><h1 id="ttl"></h1><div class="dim">${esc(doc.format.key)} · ${doc.format.w}×${doc.format.h} · created ${fmtDate(doc.createdAt)}</div></div>
      <div class="row">
        <button class="btn ghost" id="save">Save</button>
        <button class="btn" id="pptx">Export editable PPTX</button>
      </div>
    </div>
    <div class="editor">
      <div class="panel">
        <div class="row" style="justify-content:space-between"><b>Layers</b><button class="btn small ghost" id="addText">+ Text</button></div>
        <ul class="layers" id="layers"></ul>
      </div>
      <div class="stage"><canvas id="c"></canvas></div>
      <div class="panel" id="props"></div>
    </div>
    ${doc.format.key === "imported" ? "" : `<div class="panel" style="margin-top:16px">
      <b>Photo</b>
      <p class="dim">Regenerate the background photo with the image provider. Leave the prompt empty to reuse the copy's photo brief.</p>
      <textarea id="bgPrompt" placeholder="${esc(doc.copy.imagePrompt)}"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn small" id="regen">Regenerate photo</button><span id="regenMsg" class="muted"></span></div>
    </div>`}
    <div class="panel" style="margin-top:16px">
      <b>Export high-resolution PNG</b>
      <p class="dim">Each size is redrawn from your design at full quality, with the photo filling the frame. Choose several sizes to download them together as one zip.</p>
      <div class="row" id="sizes" style="flex-wrap:wrap"></div>
      <div class="row" style="margin-top:10px">
        <div><label for="scale">Resolution</label><select id="scale"><option value="1">1× (as designed)</option><option value="2" selected>2× (sharp for print and phones)</option><option value="3">3× (largest)</option></select></div>
        <button class="btn" id="pngGo">Export PNG</button><span id="pngMsg" class="muted"></span>
      </div>
    </div>
    <p class="dim">Tip: drag the canvas to move the selected layer. Save before you export.</p>`;

  document.getElementById("ttl").textContent = doc.title;
  document.getElementById("save").onclick = saveDoc;
  document.getElementById("pptx").onclick = exportPptx;
  document.getElementById("pngGo").onclick = exportPng;
  document.getElementById("addText").onclick = addText;
  const rg = document.getElementById("regen");
  if (rg) rg.onclick = regenerate;
  renderSizes();

  const canvas = document.getElementById("c");
  canvas.width = doc.format.w;
  canvas.height = doc.format.h;
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  window.onbeforeunload = () => (dirty ? "You have unsaved changes." : undefined);
  renderPanels();
  redraw();
}

function markDirty() {
  dirty = true;
  document.getElementById("save").textContent = "Save *";
}

function renderPanels() {
  const list = document.getElementById("layers");
  list.innerHTML = doc.layers.slice().reverse().map((L) => `
    <li data-id="${esc(L.id)}" class="${L.id === selected ? "sel" : ""} ${L.hidden ? "off" : ""}">${esc(L.name)}</li>`).join("");
  list.querySelectorAll("li").forEach((li) => (li.onclick = () => { selected = li.dataset.id; renderPanels(); redraw(); }));
  renderProps();
}

function renderProps() {
  const box = document.getElementById("props");
  const L = doc.layers.find((x) => x.id === selected);
  if (!L) { box.innerHTML = `<p class="muted">Select a layer.</p>`; return; }
  const num = (k, label) => `<div><label>${label}</label><input type="number" data-k="${k}" value="${Math.round(L[k] ?? 0)}"></div>`;
  const common = `
    <label>Name</label><input data-k="name" value="${esc(L.name)}">
    <div class="row">${num("x", "X")}${num("y", "Y")}</div>
    <div class="row">${num("w", "Width")}${num("h", "Height")}</div>`;
  let specific = "";
  if (L.type === "text") {
    specific = `
      <label>Text</label><textarea data-k="text">${esc(L.text)}</textarea>
      <div class="row">${num("size", "Size (px)")}
        <div><label>Colour</label><input type="color" data-k="color" value="${esc(L.color)}"></div></div>
      <label>Font</label><input data-k="font" value="${esc(L.font || "Arial")}">
      <div class="row"><label class="row"><input type="checkbox" data-k="bold" ${L.bold ? "checked" : ""}> Bold</label>
        <label class="row"><input type="checkbox" data-k="italic" ${L.italic ? "checked" : ""}> Italic</label></div>
      <div class="row"><div><label>Align</label><select data-k="align">${["left", "center", "right"].map((a) => `<option ${L.align === a ? "selected" : ""}>${a}</option>`).join("")}</select></div>
        <div><label>Vertical</label><select data-k="valign">${["top", "middle", "bottom"].map((a) => `<option ${L.valign === a ? "selected" : ""}>${a}</option>`).join("")}</select></div></div>`;
  } else if (L.type === "shape") {
    specific = `<label>Fill</label><input type="color" data-k="fill" value="${esc(L.fill)}">
      <label>Corner rounding (0 to 0.5)</label><input type="number" step="0.05" min="0" max="0.5" data-k="radius" value="${L.radius || 0}">`;
  }
  box.innerHTML = `${common}${specific}
    <label class="row" style="margin-top:12px"><input type="checkbox" data-k="hidden" ${L.hidden ? "checked" : ""}> Hidden in export</label>
    <div class="row" style="margin-top:12px"><button class="btn small danger" id="del">Delete layer</button></div>`;

  box.querySelectorAll("[data-k]").forEach((el) => {
    el.oninput = el.onchange = () => {
      const k = el.dataset.k;
      let v;
      if (el.type === "checkbox") v = el.checked;
      else if (el.type === "number") v = Number(el.value) || 0;
      else v = el.value;
      L[k] = v;
      if (k === "name") renderPanels();
      markDirty();
      redraw();
    };
  });
  document.getElementById("del").onclick = () => {
    doc.layers = doc.layers.filter((x) => x.id !== L.id);
    selected = doc.layers[0]?.id || null;
    markDirty();
    renderPanels();
    redraw();
  };
}

function addText() {
  const id = "t" + Math.random().toString(36).slice(2, 8);
  const W = doc.format.w, H = doc.format.h;
  doc.layers.push({ id, type: "text", name: "Text", x: Math.round(W * 0.1), y: Math.round(H * 0.45), w: Math.round(W * 0.6), h: Math.round(H * 0.08), text: "New text", size: Math.round(W * 0.035), bold: false, italic: false, color: doc.brand.ink, align: "left", valign: "top", font: doc.brand.font });
  selected = id;
  markDirty();
  renderPanels();
  redraw();
}

// ---- Drawing ---------------------------------------------------------------
function redraw() {
  const canvas = document.getElementById("c");
  if (!canvas || !doc) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const L of doc.layers) {
    if (L.hidden) continue;
    if (L.type === "image") {
      if (bgImage && bgImage.complete && bgImage.naturalWidth) ctx.drawImage(bgImage, L.x, L.y, L.w, L.h);
      else {
        const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
        g.addColorStop(0, doc.brand.primary); g.addColorStop(1, doc.brand.ink);
        ctx.fillStyle = g; ctx.fillRect(L.x, L.y, L.w, L.h);
      }
    } else if (L.type === "shape") {
      ctx.fillStyle = L.fill;
      roundRect(ctx, L.x, L.y, L.w, L.h, Math.min(L.w, L.h) * (L.radius || 0));
      ctx.fill();
    } else if (L.type === "text") {
      drawText(ctx, L);
    }
    if (L.id === selected) {
      ctx.save();
      ctx.strokeStyle = "#2f7bd6"; ctx.lineWidth = Math.max(2, canvas.width / 400); ctx.setLineDash([8, 6]);
      ctx.strokeRect(L.x, L.y, L.w, L.h);
      ctx.restore();
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawText(ctx, L) {
  ctx.save();
  ctx.font = `${L.italic ? "italic " : ""}${L.bold ? "bold " : ""}${L.size}px "${L.font || "Arial"}", sans-serif`;
  ctx.fillStyle = L.color;
  ctx.textBaseline = "top";
  const lines = [];
  for (const para of String(L.text || "").split("\n")) lines.push(...wrap(ctx, para, L.w));
  const lh = L.size * 1.2;
  const block = lines.length * lh;
  let y = L.y;
  if (L.valign === "middle") y = L.y + (L.h - block) / 2;
  if (L.valign === "bottom") y = L.y + L.h - block;
  for (const line of lines) {
    let x = L.x;
    const width = ctx.measureText(line).width;
    if (L.align === "center") x = L.x + (L.w - width) / 2;
    if (L.align === "right") x = L.x + L.w - width;
    ctx.fillText(line, x, y);
    y += lh;
  }
  ctx.restore();
}

function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const out = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; }
    else line = test;
  }
  out.push(line);
  return out;
}

// ---- Pointer: move layers --------------------------------------------------
function canvasPoint(evt) {
  const canvas = document.getElementById("c");
  const r = canvas.getBoundingClientRect();
  return { x: ((evt.clientX - r.left) / r.width) * canvas.width, y: ((evt.clientY - r.top) / r.height) * canvas.height };
}
function onDown(evt) {
  const p = canvasPoint(evt);
  const hit = [...doc.layers].reverse().find((L) => !L.hidden && p.x >= L.x && p.x <= L.x + L.w && p.y >= L.y && p.y <= L.y + L.h && L.type !== "image");
  if (!hit) return;
  selected = hit.id;
  drag = { id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y };
  document.getElementById("c").setPointerCapture(evt.pointerId);
  renderPanels();
  redraw();
}
function onMove(evt) {
  if (!drag) return;
  const p = canvasPoint(evt);
  const L = doc.layers.find((x) => x.id === drag.id);
  if (!L) return;
  L.x = Math.round(p.x - drag.dx);
  L.y = Math.round(p.y - drag.dy);
  markDirty();
  redraw();
}
function onUp() {
  if (drag) renderProps();
  drag = null;
}

// ---- Actions ---------------------------------------------------------------
async function saveDoc() {
  const title = document.getElementById("ttl").textContent;
  const out = await api("PUT", `/api/creatives/${doc.id}`, { title, layers: doc.layers });
  doc = out.creative;
  dirty = false;
  document.getElementById("save").textContent = "Save";
  toast("Saved.");
}

async function exportPptx() {
  if (dirty) await saveDoc();
  const btn = document.getElementById("pptx");
  btn.disabled = true;
  try {
    const out = await api("POST", `/api/creatives/${doc.id}/export/pptx`);
    toast("Editable PPTX ready. Downloading…");
    const a = document.createElement("a");
    a.href = out.url;
    a.download = "creative.pptx";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ---- High-resolution PNG export -------------------------------------------
// The design is laid out at its own size. For each chosen size it is scaled to fit the frame
// (centred), and the photo fills the whole frame, so nothing is cropped from the text.
function exportTargets() {
  const out = [{ key: "design", label: `Same as design (${doc.format.w}×${doc.format.h})`, w: doc.format.w, h: doc.format.h }];
  for (const [k, f] of Object.entries(formats)) {
    if (k !== doc.format.key) out.push({ key: k, label: f.label, w: f.w, h: f.h });
  }
  return out;
}

function renderSizes() {
  const box = document.getElementById("sizes");
  if (!box) return;
  box.innerHTML = exportTargets().map((t, i) => `
    <label class="row" style="margin-right:14px"><input type="checkbox" data-size="${esc(t.key)}" ${i === 0 ? "checked" : ""}> ${esc(t.label)}</label>`).join("");
}

function drawCover(ctx, img, W, H) {
  const r = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const sw = img.naturalWidth * r, sh = img.naturalHeight * r;
  ctx.drawImage(img, (W - sw) / 2, (H - sh) / 2, sw, sh);
}

function drawDesign(ctx, W, H) {
  const dw = doc.format.w, dh = doc.format.h;
  if (bgImage && bgImage.complete && bgImage.naturalWidth) drawCover(ctx, bgImage, W, H);
  else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, doc.brand.primary); g.addColorStop(1, doc.brand.ink);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const s = Math.min(W / dw, H / dh);
  ctx.save();
  ctx.setTransform(s, 0, 0, s, (W - dw * s) / 2, (H - dh * s) / 2);
  for (const L of doc.layers) {
    if (L.hidden || L.type === "image") continue;
    if (L.type === "shape") {
      ctx.fillStyle = L.fill;
      roundRect(ctx, L.x, L.y, L.w, L.h, Math.min(L.w, L.h) * (L.radius || 0));
      ctx.fill();
    } else if (L.type === "text") drawText(ctx, L);
  }
  ctx.restore();
}

function renderPng(W, H) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  drawDesign(c.getContext("2d"), W, H);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture could not be made."))), "image/png"));
}

async function exportPng() {
  if (dirty) await saveDoc();
  const picked = [...document.querySelectorAll("[data-size]:checked")].map((el) => el.dataset.size);
  const targets = exportTargets().filter((t) => picked.includes(t.key));
  if (!targets.length) { toast("Choose at least one size.", true); return; }
  const scale = Number(document.getElementById("scale").value) || 2;
  const btn = document.getElementById("pngGo");
  const msg = document.getElementById("pngMsg");
  btn.disabled = true;
  try {
    const files = [];
    for (const t of targets) {
      const W = Math.round(t.w * scale), H = Math.round(t.h * scale);
      if (Math.max(W, H) > 8192) throw new Error(`${t.w}×${t.h} at ${scale}× is too large. Choose a smaller resolution.`);
      msg.textContent = `Drawing ${W}×${H}…`;
      const blob = await renderPng(W, H);
      files.push({ name: `${slug(doc.title)}-${W}x${H}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    if (files.length === 1) download(new Blob([files[0].data], { type: "image/png" }), files[0].name);
    else download(makeZip(files), `${slug(doc.title)}-png.zip`);
    msg.textContent = "";
    toast(files.length === 1 ? "PNG downloaded." : `${files.length} PNGs downloaded as a zip.`);
  } catch (e) {
    msg.textContent = "";
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

function slug(s) {
  return String(s || "creative").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "creative";
}

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Minimal zip writer (stored, no compression). PNG files are already compressed.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh, name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(ch, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

// ---- Import a finished creative ---------------------------------------------
function importPage() {
  view.innerHTML = `
    <h1>Import a creative</h1>
    <p class="muted">Bring in a finished creative, for example one made in ChatGPT. The app reads the text, removes it from the picture, and rebuilds the text as editable layers you can move, restyle and export.</p>
    <div class="card" style="max-width:640px">
      <label for="file">Image (PNG, JPG or WebP, up to 18 MB)</label>
      <input id="file" type="file" accept="image/png,image/jpeg,image/webp">
      <div id="preview" style="margin-top:12px"></div>
      <label class="row" style="margin-top:12px"><input type="checkbox" id="analyse" checked> Read the text and make it editable (uses your text AI key from Settings)</label>
      <div class="row" style="margin-top:14px"><button class="btn" id="go" disabled>Import</button><span id="status" class="muted"></span></div>
    </div>`;
  let dataUrl = null;
  document.getElementById("file").onchange = (e) => {
    const f = e.target.files[0];
    dataUrl = null;
    document.getElementById("go").disabled = true;
    if (!f) return;
    if (f.size > 18 * 1024 * 1024) { toast("That image is over 18 MB. Export a smaller file and try again.", true); e.target.value = ""; return; }
    const reader = new FileReader();
    reader.onload = () => {
      dataUrl = reader.result;
      document.getElementById("preview").innerHTML = `<img src="${dataUrl}" alt="" style="max-width:100%;max-height:360px;border-radius:8px;border:1px solid var(--line,#e5e0d6)">`;
      document.getElementById("go").disabled = false;
    };
    reader.readAsDataURL(f);
  };
  document.getElementById("go").onclick = async () => {
    const btn = document.getElementById("go");
    const status = document.getElementById("status");
    btn.disabled = true;
    status.textContent = "Reading the picture and rebuilding the text. This can take a minute…";
    try {
      const out = await api("POST", "/api/imports", { image: dataUrl, analyse: document.getElementById("analyse").checked });
      if (out.imageNote) toast(out.imageNote);
      location.hash = `#/c/${out.creative.id}`;
    } catch (e) {
      status.textContent = "";
      toast(e.message, true);
      btn.disabled = false;
    }
  };
}

async function regenerate() {
  const btn = document.getElementById("regen");
  const msg = document.getElementById("regenMsg");
  btn.disabled = true;
  msg.textContent = "Making a new photo…";
  try {
    const prompt = document.getElementById("bgPrompt").value.trim();
    const out = await api("POST", `/api/creatives/${doc.id}/background`, { prompt });
    doc = out.creative;
    bgImage = new Image();
    bgImage.onload = redraw;
    bgImage.src = `/files/creatives/${doc.id}/bg.png?v=${Date.now()}`;
    msg.textContent = "";
    toast("New photo added. Save to keep your edits.");
  } catch (e) {
    msg.textContent = "";
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ---- Settings --------------------------------------------------------------
async function settings() {
  const s = await api("GET", "/api/settings");
  const opts = (table, current) => Object.entries(table).map(([k, v]) => `<option value="${k}" ${k === current ? "selected" : ""}>${esc(v.label)}</option>`).join("");
  const keyBox = (p, label) => {
    const st = s.keys[p] || { saved: false };
    return `<div class="keybox">
      <b>${esc(label)}</b>
      <div class="dim">${st.saved ? `Key saved (${esc(st.hint)}). Enter a new one to replace it.` : "No key saved."}</div>
      <div class="row" style="margin-top:8px"><input type="password" autocomplete="off" placeholder="Paste API key" data-key="${p}" style="max-width:420px">
        <button class="btn small" data-save="${p}">Save key</button>
        ${st.saved ? `<button class="btn small ghost" data-clear="${p}">Remove</button>` : ""}</div>
    </div>`;
  };
  view.innerHTML = `
    <h1>Settings</h1>
    <p class="muted">API keys are encrypted on this server and never shown again in full. They are not stored in the browser.</p>

    <h2>AI providers</h2>
    <div class="grid2">
      <div class="card">
        <h3>Text (copy)</h3>
        <label>Provider</label><select id="textProv">${opts(s.providers.text, s.text.provider)}</select>
        <label>Model</label><input id="textModel" value="${esc(s.text.model)}">
        <div class="row" style="margin-top:10px"><button class="btn small" id="saveText">Save</button><button class="btn small ghost" id="testText">Test</button></div>
      </div>
      <div class="card">
        <h3>Image (photo)</h3>
        <label>Provider</label><select id="imgProv">${opts(s.providers.image, s.image.provider)}</select>
        <label>Model</label><input id="imgModel" value="${esc(s.image.model)}">
        <div class="row" style="margin-top:10px"><button class="btn small" id="saveImg">Save</button><button class="btn small ghost" id="testImg">Test (uses credits)</button></div>
      </div>
    </div>

    <h2>API keys</h2>
    ${keyBox("anthropic", "Anthropic (Claude) key")}
    ${keyBox("openai", "OpenAI key (text and images)")}
    ${keyBox("gemini", "Google Gemini key (images)")}

    <h2>Brand</h2>
    <div class="card" style="max-width:640px">
      <div class="row">
        <div style="flex:1"><label>Brand name</label><input id="bName" value="${esc(s.brand.name)}"></div>
        <div style="flex:1"><label>Font</label><input id="bFont" value="${esc(s.brand.font)}"></div>
      </div>
      <div class="row">
        <div><label>Primary</label><input type="color" id="bPrimary" value="${esc(s.brand.primary)}"></div>
        <div><label>Text colour</label><input type="color" id="bInk" value="${esc(s.brand.ink)}"></div>
        <div><label>Panel</label><input type="color" id="bPanel" value="${esc(s.brand.panel)}"></div>
        <div><label>Text on primary</label><input type="color" id="bOn" value="${esc(s.brand.onPrimary)}"></div>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn" id="saveBrand">Save brand</button></div>
    </div>`;

  const put = (body) => api("PUT", "/api/settings", body);
  document.getElementById("saveText").onclick = async () => {
    await put({ text: { provider: document.getElementById("textProv").value, model: document.getElementById("textModel").value } });
    toast("Text provider saved.");
  };
  document.getElementById("saveImg").onclick = async () => {
    await put({ image: { provider: document.getElementById("imgProv").value, model: document.getElementById("imgModel").value } });
    toast("Image provider saved.");
  };
  document.getElementById("saveBrand").onclick = async () => {
    await put({ brand: { name: val("bName"), font: val("bFont"), primary: val("bPrimary"), ink: val("bInk"), panel: val("bPanel"), onPrimary: val("bOn") } });
    toast("Brand saved.");
  };
  document.getElementById("testText").onclick = () => runTest("text");
  document.getElementById("testImg").onclick = () => runTest("image");
  view.querySelectorAll("[data-save]").forEach((b) => (b.onclick = async () => {
    const p = b.dataset.save;
    const input = view.querySelector(`[data-key="${p}"]`);
    if (!input.value.trim()) return toast("Paste a key first.", true);
    try {
      await api("PUT", "/api/settings/key", { provider: p, key: input.value });
      toast("Key saved.");
      settings();
    } catch (e) { toast(e.message, true); }
  }));
  view.querySelectorAll("[data-clear]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Remove this key from the studio?")) return;
    await api("PUT", "/api/settings/key", { provider: b.dataset.clear, clear: true });
    toast("Key removed.");
    settings();
  }));
}

const val = (id) => document.getElementById(id).value;

async function runTest(kind) {
  toast(kind === "text" ? "Testing the text AI…" : "Testing the image AI…");
  try {
    const out = await api("POST", "/api/settings/test", { kind });
    toast(out.message);
  } catch (e) { toast(e.message, true); }
}

// ---- Sign-in, setup, account, users ---------------------------------------
function authCard(title, body) {
  view.innerHTML = `<div class="card" style="max-width:420px;margin:40px auto">
    <h1>${esc(title)}</h1>${body}</div>`;
}

async function afterSignIn(user) {
  me = user;
  setupNeeded = false;
  renderNav();
  if (user.mustChange) { location.hash = "#/account"; toast("Please choose your own password first."); return; }
  location.hash = "#/";
  route();
}

function login() {
  authCard("Sign in", `
    <p class="muted">Use the account your admin gave you.</p>
    <label for="em">Email</label><input id="em" type="email" autocomplete="username">
    <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password">
    <div class="row" style="margin-top:14px"><button class="btn" id="go">Sign in</button><span id="msg" class="err"></span></div>`);
  const submit = async () => {
    const btn = document.getElementById("go");
    btn.disabled = true;
    try {
      const out = await api("POST", "/api/auth/login", { email: document.getElementById("em").value, password: document.getElementById("pw").value });
      await afterSignIn(out.user);
    } catch (e) {
      document.getElementById("msg").textContent = e.message;
      btn.disabled = false;
    }
  };
  document.getElementById("go").onclick = submit;
  document.getElementById("pw").onkeydown = (e) => { if (e.key === "Enter") submit(); };
}

function setup() {
  authCard("Set up the studio", `
    <p class="muted">Create the first admin account. Anyone who opens the app before an admin exists can do this, so finish setup right after the app starts.</p>
    <label for="name">Your name</label><input id="name">
    <label for="em">Email</label><input id="em" type="email" autocomplete="username">
    <label for="pw">Password (at least 10 characters)</label><input id="pw" type="password" autocomplete="new-password">
    <div class="row" style="margin-top:14px"><button class="btn" id="go">Create admin account</button><span id="msg" class="err"></span></div>`);
  document.getElementById("go").onclick = async () => {
    const btn = document.getElementById("go");
    btn.disabled = true;
    try {
      const out = await api("POST", "/api/auth/setup", {
        name: document.getElementById("name").value,
        email: document.getElementById("em").value,
        password: document.getElementById("pw").value,
      });
      setupNeeded = false;
      await afterSignIn(out.user);
    } catch (e) {
      document.getElementById("msg").textContent = e.message;
      btn.disabled = false;
    }
  };
}

function account() {
  view.innerHTML = `
    <h1>Your account</h1>
    <p class="muted">${esc(me.email)} · ${esc(me.role)}</p>
    <div class="card" style="max-width:420px">
      ${me.mustChange ? `<p class="err">Choose a new password to continue.</p>` : ""}
      <h3>Change password</h3>
      <label for="cur">Current password</label><input id="cur" type="password" autocomplete="current-password">
      <label for="next">New password (at least 10 characters)</label><input id="next" type="password" autocomplete="new-password">
      <div class="row" style="margin-top:12px"><button class="btn" id="go">Change password</button><span id="msg"></span></div>
    </div>`;
  document.getElementById("go").onclick = async () => {
    try {
      const out = await api("POST", "/api/auth/password", { current: document.getElementById("cur").value, next: document.getElementById("next").value });
      me = out.user;
      renderNav();
      toast("Password changed.");
      location.hash = "#/";
    } catch (e) {
      document.getElementById("msg").textContent = e.message;
      document.getElementById("msg").className = "err";
    }
  };
}

async function users() {
  if (me.role !== "admin") { view.innerHTML = `<p class="err">Only admins can manage users.</p>`; return; }
  const data = await api("GET", "/api/users");
  const rows = data.users.map((u) => `<tr>
      <td>${esc(u.name)}<div class="dim">${esc(u.email)}</div></td>
      <td>${esc(u.role)}</td>
      <td>${u.disabled ? "Disabled" : u.mustChange ? "Must change password" : "Active"}</td>
      <td class="row">
        <button class="btn small ghost" data-act="role" data-id="${u.id}" data-role="${u.role === "admin" ? "member" : "admin"}">Make ${u.role === "admin" ? "member" : "admin"}</button>
        <button class="btn small ghost" data-act="disable" data-id="${u.id}" data-off="${u.disabled ? "0" : "1"}">${u.disabled ? "Enable" : "Disable"}</button>
        <button class="btn small ghost" data-act="reset" data-id="${u.id}">Reset password</button>
      </td></tr>`).join("");
  view.innerHTML = `
    <h1>Users</h1>
    <p class="muted">Add colleagues here. Each gets a temporary password, shown once. Send it to them privately; they must choose their own password at first sign-in.</p>
    <div class="card" style="max-width:640px">
      <h3>Add a person</h3>
      <div class="row">
        <div style="flex:1"><label for="ne">Email</label><input id="ne" type="email"></div>
        <div style="flex:1"><label for="nn">Name</label><input id="nn"></div>
        <div><label for="nr">Role</label><select id="nr"><option value="member">Member</option><option value="admin">Admin</option></select></div>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn" id="add">Add person</button><span id="addmsg"></span></div>
    </div>
    <h2>Everyone</h2>
    <table><thead><tr><th>Person</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;

  const showTemp = (name, pw) => {
    document.getElementById("addmsg").innerHTML = `<span class="ok">${esc(name)}'s temporary password: <b>${esc(pw)}</b></span> <span class="dim">Shown once.</span>`;
  };
  document.getElementById("add").onclick = async () => {
    try {
      const out = await api("POST", "/api/users", { email: document.getElementById("ne").value, name: document.getElementById("nn").value, role: document.getElementById("nr").value });
      showTemp(out.user.name, out.tempPassword);
    } catch (e) { document.getElementById("addmsg").textContent = e.message; }
  };
  view.querySelectorAll("[data-act]").forEach((b) => (b.onclick = async () => {
    const id = b.dataset.id;
    try {
      if (b.dataset.act === "role") await api("PATCH", `/api/users/${id}`, { role: b.dataset.role });
      if (b.dataset.act === "disable") await api("PATCH", `/api/users/${id}`, { disabled: b.dataset.off === "1" });
      if (b.dataset.act === "reset") {
        if (!confirm("Reset this person's password? They will be signed out.")) return;
        const out = await api("PATCH", `/api/users/${id}`, { resetPassword: true });
        toast(`Temporary password: ${out.tempPassword} (shown once)`);
      }
      users();
    } catch (e) { toast(e.message, true); }
  }));
}
