import { ImageResponse } from "next/og";
import { loadImage, toDataUrl } from "../files";
import { FORMATS } from "./options";
export { AD_SET, FORMATS, LAYOUTS } from "./options";

// Pixel-exact branded designs: logo, colours, font and text are placed by code (never "painted"
// by AI), so spelling and brand colours are always right. Rendered to PNG with next/og.


export interface Brand {
  brandName?: string;
  primaryColor?: string;
  accentColor?: string;
  textColor?: string;
  backgroundColor?: string;
  logoUrl?: string;
  fontFamily?: string;
}

export interface DesignInput {
  format: string;
  layout: string;
  headline: string;
  subtext?: string;
  cta?: string;
  eyebrow?: string;
  imageUrl?: string;
  brand: Brand;
}

const hex = (v: string | undefined, fallback: string) => {
  const s = String(v ?? "").trim();
  return /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s) ? (s.startsWith("#") ? s : `#${s}`) : fallback;
};

// ---------- fonts (Google Fonts, cached) ----------
const g = globalThis as unknown as { __fonts?: Map<string, { name: string; data: ArrayBuffer; weight: 400 | 700 | 800; style: "normal" }[]> };
const fontCache = (g.__fonts ??= new Map());

async function loadFonts(family: string) {
  const name = family.trim() || "Inter";
  if (fontCache.has(name)) return fontCache.get(name)!;
  const fonts: { name: string; data: ArrayBuffer; weight: 400 | 700 | 800; style: "normal" }[] = [];
  try {
    // Without a browser user agent Google Fonts serves TrueType, which the renderer needs.
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}:wght@400;700;800`, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.text() : ""));
    for (const block of css.split("@font-face").slice(1)) {
      const weight = Number(block.match(/font-weight:\s*(\d+)/)?.[1]) as 400 | 700 | 800;
      const url = block.match(/url\((https:[^)]+\.(?:ttf|otf|woff))\)/)?.[1];
      if (!url || ![400, 700, 800].includes(weight) || fonts.some((f) => f.weight === weight)) continue;
      fonts.push({ name, data: await fetch(url).then((r) => r.arrayBuffer()), weight, style: "normal" });
    }
  } catch { /* fall back to the built-in font */ }
  if (fonts.length) fontCache.set(name, fonts);
  return fonts;
}

async function asDataUrl(src?: string) {
  if (!src?.trim()) return undefined;
  const img = await loadImage(src);
  if (!/image\/(png|jpeg|gif|svg\+xml)/.test(img.mimeType)) {
    throw new Error(`Designs can use PNG, JPG or SVG images; this one is ${img.mimeType}. Use a PNG/JPG link.`);
  }
  return toDataUrl(img);
}

/** Render one design to a PNG. */
export async function renderDesign(d: DesignInput): Promise<{ png: Buffer; width: number; height: number }> {
  const f = FORMATS[d.format] ?? FORMATS.square;
  const { w, h } = f;
  const b = d.brand;
  const primary = hex(b.primaryColor, "#1e1b4b");
  const accent = hex(b.accentColor, "#f59e0b");
  const dark = hex(b.textColor, "#111827");
  const light = hex(b.backgroundColor, "#ffffff");
  const [photo, logo, fonts] = await Promise.all([asDataUrl(d.imageUrl), asDataUrl(b.logoUrl), loadFonts(b.fontFamily ?? "Inter")]);
  const fontFamily = fonts.length ? fonts[0].name : undefined;

  const unit = Math.min(w, h);
  const wide = w / h > 1.6;
  const tall = h / w > 1.2;
  const headline = String(d.headline ?? "").trim();
  if (!headline) throw new Error("The headline is empty.");
  // Shrink long headlines so they always fit.
  const len = headline.length;
  const hSize = Math.round(unit * (wide ? 0.13 : 0.088) * (len > 70 ? 0.62 : len > 45 ? 0.75 : len > 25 ? 0.88 : 1));
  const sSize = Math.round(hSize * (wide ? 0.42 : 0.4));
  const pad = Math.round(unit * (wide ? 0.09 : 0.075));
  const layout = d.layout === "overlay" && !photo ? "bold" : d.layout;

  const Logo = ({ color }: { color: string }) =>
    logo ? (
      <img src={logo} height={Math.round(unit * 0.075)} style={{ objectFit: "contain", maxWidth: unit * 0.45 }} />
    ) : b.brandName ? (
      <div style={{ display: "flex", fontSize: Math.round(unit * 0.034), fontWeight: 800, color, letterSpacing: 1 }}>{b.brandName}</div>
    ) : null;

  const Text = ({ color, sub }: { color: string; sub: string }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: Math.round(unit * 0.022) }}>
      {d.eyebrow ? (
        <div style={{ display: "flex" }}>
          <div style={{ display: "flex", background: accent, color: "#fff", fontSize: Math.round(sSize * 0.72), fontWeight: 700, padding: `${Math.round(unit * 0.008)}px ${Math.round(unit * 0.02)}px`, borderRadius: 999, textTransform: "uppercase", letterSpacing: 2 }}>
            {d.eyebrow}
          </div>
        </div>
      ) : null}
      <div style={{ display: "flex", fontSize: hSize, fontWeight: 800, lineHeight: 1.08, color, letterSpacing: -1 }}>{headline}</div>
      {d.subtext ? <div style={{ display: "flex", fontSize: sSize, lineHeight: 1.35, color: sub, fontWeight: 400 }}>{d.subtext}</div> : null}
      {d.cta ? (
        <div style={{ display: "flex", marginTop: Math.round(unit * 0.012) }}>
          <div style={{ display: "flex", background: accent, color: "#fff", fontSize: Math.round(sSize * 0.95), fontWeight: 700, padding: `${Math.round(unit * 0.018)}px ${Math.round(unit * 0.04)}px`, borderRadius: Math.round(unit * 0.012) }}>
            {d.cta}
          </div>
        </div>
      ) : null}
    </div>
  );

  let body;
  if (layout === "overlay") {
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", position: "relative" }}>
        <img src={photo!} width={w} height={h} style={{ position: "absolute", top: 0, left: 0, width: w, height: h, objectFit: "cover" }} />
        <div style={{ position: "absolute", top: 0, left: 0, width: w, height: h, display: "flex", backgroundImage: `linear-gradient(to ${wide ? "right" : "bottom"}, rgba(0,0,0,0.05) 0%, rgba(0,0,0,0.25) 40%, rgba(0,0,0,0.82) 100%)` }} />
        <div style={{ position: "absolute", top: 0, left: 0, width: w, height: h, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: pad, ...(wide ? { alignItems: "flex-end" } : {}) }}>
          <div style={{ display: "flex", width: "100%" }}><Logo color="#fff" /></div>
          <div style={{ display: "flex", maxWidth: wide ? w * 0.55 : w - pad * 2 }}><Text color="#fff" sub="rgba(255,255,255,0.88)" /></div>
        </div>
      </div>
    );
  } else if (layout === "split") {
    const imgBox = wide ? { width: Math.round(w * 0.48), height: h } : { width: w, height: Math.round(h * (tall ? 0.52 : 0.5)) };
    body = (
      <div style={{ display: "flex", flexDirection: wide ? "row" : "column", width: "100%", height: "100%", background: primary }}>
        {photo ? <img src={photo} width={imgBox.width} height={imgBox.height} style={{ ...imgBox, objectFit: "cover" }} /> : <div style={{ display: "flex", ...imgBox, background: accent }} />}
        <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "space-between", padding: pad }}>
          <Text color="#fff" sub="rgba(255,255,255,0.85)" />
          <div style={{ display: "flex", marginTop: pad * 0.5 }}><Logo color="#fff" /></div>
        </div>
      </div>
    );
  } else if (layout === "minimal") {
    body = (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", background: light, padding: pad }}>
        <div style={{ display: "flex", width: Math.round(unit * 0.12), height: Math.round(unit * 0.014), background: accent, borderRadius: 99 }} />
        <div style={{ display: "flex", maxWidth: wide ? w * 0.7 : w - pad * 2 }}><Text color={dark} sub={`${dark}bb`} /></div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
          <Logo color={primary} />
          {photo ? <img src={photo} width={Math.round(unit * 0.2)} height={Math.round(unit * 0.2)} style={{ borderRadius: 999, objectFit: "cover" }} /> : <div style={{ display: "flex" }} />}
        </div>
      </div>
    );
  } else {
    // bold: brand colour, soft decoration, logo top, photo card, text below (or beside on wide sizes)
    const circle = Math.round(unit * 1.2);
    const photoW = wide ? Math.round(h * 0.78) : w - pad * 2;
    const photoH = wide ? Math.round(h * 0.78) : Math.round(h * (tall ? 0.4 : 0.3));
    const Photo = photo ? (
      <img src={photo} width={photoW} height={photoH} style={{ width: photoW, height: photoH, flexShrink: 0, borderRadius: Math.round(unit * 0.035), objectFit: "cover" }} />
    ) : null;
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", background: primary, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", display: "flex", width: circle, height: circle, borderRadius: 9999, background: "rgba(255,255,255,0.06)", right: -circle * 0.45, top: -circle * 0.4 }} />
        <div style={{ position: "absolute", display: "flex", width: circle * 0.6, height: circle * 0.6, borderRadius: 9999, background: "rgba(255,255,255,0.05)", left: -circle * 0.25, bottom: -circle * 0.3 }} />
        {wide ? (
          <div style={{ display: "flex", width: "100%", height: "100%", padding: pad, alignItems: "center", gap: pad }}>
            <div style={{ display: "flex", flex: 1, flexDirection: "column", gap: Math.round(unit * 0.05) }}>
              <Logo color="#fff" />
              <Text color="#fff" sub="rgba(255,255,255,0.85)" />
            </div>
            {Photo}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: pad, gap: Math.round(unit * 0.05) }}>
            <div style={{ display: "flex" }}><Logo color="#fff" /></div>
            {Photo}
            <div style={{ display: "flex", flexDirection: "column", flexShrink: 0, ...(photo ? {} : { flexGrow: 1, justifyContent: "center" }) }}><Text color="#fff" sub="rgba(255,255,255,0.85)" /></div>
          </div>
        )}
      </div>
    );
  }

  const res = new ImageResponse(
    <div style={{ display: "flex", width: w, height: h, fontFamily }}>{body}</div>,
    { width: w, height: h, ...(fonts.length ? { fonts } : {}) },
  );
  const png = Buffer.from(await res.arrayBuffer());
  if (png.length < 100) throw new Error("The design could not be drawn.");
  return { png, width: w, height: h };
}
