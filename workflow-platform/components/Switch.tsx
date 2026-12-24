"use client";
export default function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <span className={`switch ${on ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); onChange(!on); }} role="switch" aria-checked={on}>
      <span className="track" />
      {label}
    </span>
  );
}
