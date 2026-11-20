import type { ReactNode } from "react";

type Tone = "neutral" | "accent" | "warn" | "danger" | "muted";

const toneClasses: Record<Tone, string> = {
  neutral: "border-line bg-surface text-ink",
  accent: "border-accent/30 bg-accent-soft text-accent",
  warn: "border-warn/30 bg-amber-50 text-warn",
  danger: "border-danger/30 bg-red-50 text-danger",
  muted: "border-line bg-background text-muted",
};

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}
