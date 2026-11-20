import type { AuditEventRow } from "@/lib/db/repos/audit";
import { formatDateTime } from "@/lib/format";

function record(payload: unknown): Record<string, unknown> {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

function value(input: unknown): string {
  if (typeof input === "string") return input;
  if (typeof input === "number") return String(input);
  if (input === null || input === undefined) return "—";
  return JSON.stringify(input);
}

type CriterionPayload = {
  criterion_name?: unknown;
  points?: unknown;
  max_points?: unknown;
  cited_spans?: unknown;
};

function eventView(event: AuditEventRow): {
  title: string;
  detail: string;
  extra?: string;
} {
  const payload = record(event.payload);
  switch (event.event_type) {
    case "run_created":
      return {
        title: "Grading run created",
        detail: `tier ${value(payload.tier)} · prompt ${value(payload.prompt_version)} · ${value(payload.jobs_enqueued)} job(s) enqueued · batch ${value(payload.batch_id).slice(0, 8)}`,
      };
    case "grade_completed":
      return {
        title: "AI score recorded",
        detail: `${value(payload.total_points)} / ${value(payload.max_points)} · tier ${value(payload.tier_used)} · prompt ${value(payload.prompt_version)} · model ${value(payload.model_version)} · ${value(payload.latency_ms)} ms`,
        extra: Array.isArray(payload.criterion_scores)
          ? (payload.criterion_scores as CriterionPayload[])
              .map(
                (score) =>
                  `${value(score.criterion_name)}: ${value(score.points)} / ${value(score.max_points)} (${value(score.cited_spans)} citation(s))`,
              )
              .join("\n")
          : undefined,
      };
    case "override_recorded":
      return {
        title: `Override: ${value(payload.criterion_name)}`,
        detail: `${value(payload.original_points)} → ${value(payload.corrected_points)} points${payload.note ? ` · “${value(payload.note)}”` : ""}`,
      };
    case "feedback_released":
      return {
        title: "Feedback released to student",
        detail: `prompt ${value(payload.prompt_version)} · model ${value(payload.model_version)}`,
      };
    case "job_failed":
      return {
        title: "Grading job failed",
        detail: `after ${value(payload.attempts)} attempt(s) · ${value(payload.last_error)}`,
      };
    default:
      return {
        title: event.event_type.replaceAll("_", " "),
        detail: JSON.stringify(payload),
      };
  }
}

export function AuditTrail({ events }: { events: AuditEventRow[] }) {
  if (events.length === 0) {
    return (
      <p className="rounded border border-dashed border-line px-4 py-6 text-sm text-muted">
        No audit events yet.
      </p>
    );
  }

  return (
    <ol className="relative space-y-3 border-l border-line pl-5">
      {events.map((event) => {
        const view = eventView(event);
        return (
          <li key={event.id} className="relative">
            <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border border-accent bg-surface" />
            <div className="rounded border border-line bg-surface px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold">{view.title}</p>
                <p className="text-xs text-muted">
                  {formatDateTime(event.created_at)} · {event.actor}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted">{view.detail}</p>
              {view.extra ? (
                <pre className="mt-2 whitespace-pre-wrap rounded bg-background/70 px-2 py-1 text-[11px] leading-5 text-muted">
                  {view.extra}
                </pre>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
