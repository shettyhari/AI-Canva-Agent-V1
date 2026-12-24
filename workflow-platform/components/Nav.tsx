"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Icon from "./Icon";

const LINKS = [
  { href: "/", label: "Workflows", icon: "workflow" },
  { href: "/executions", label: "Run history", icon: "history" },
  { href: "/credentials", label: "Connections", icon: "plug" },
];

/** Sidebar on the left of every page. */
export default function Nav() {
  const path = usePathname();
  const router = useRouter();
  if (path === "/login") return null;
  const editor = path.startsWith("/workflows/");
  const on = (href: string) => (href === "/" ? path === "/" || path.startsWith("/workflows") : path.startsWith(href));
  return (
    <nav className={`side ${editor ? "compact" : ""}`}>
      <Link href="/" className="side-brand" title="Flowbase">
        <span className="side-logo"><Icon name="zap" size={17} /></span>
        <span className="side-name">Flowbase</span>
      </Link>
      <div className="side-section">Automation</div>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={`side-link ${on(l.href) ? "on" : ""}`} title={l.label}>
          <Icon name={l.icon} />
          <span className="side-label">{l.label}</span>
        </Link>
      ))}
      <div style={{ flex: 1 }} />
      <button
        className="side-link"
        title="Sign out"
        onClick={async () => { await fetch("/api/login", { method: "DELETE" }); router.push("/login"); }}
      >
        <Icon name="logout" />
        <span className="side-label">Sign out</span>
      </button>
    </nav>
  );
}
