import { BRANDS } from "@/lib/brands";

/** The app's real logo (white on its brand colour) when we have one, otherwise the module's text icon. */
export default function ModuleIcon({ brand, icon, size = "58%" }: { brand?: string; icon?: string; size?: string }) {
  const b = brand ? BRANDS[brand] : undefined;
  if (!b) return <>{icon}</>;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" role="img" aria-label={b.title}>
      <path d={b.path} />
    </svg>
  );
}

/** Brand colour for a module/connection: the logo's own colour, else the given fallback. */
export const brandColor = (brand: string | undefined, fallback: string) => (brand && BRANDS[brand] ? BRANDS[brand].hex : fallback);
