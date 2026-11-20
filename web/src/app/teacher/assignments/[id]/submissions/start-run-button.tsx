"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Progress = {
  status: string;
  total_jobs: number;
  done_jobs: number;
  failed_jobs: number;
  queued_jobs: number;
  processing_jobs: number;
  graded: number;
  fallback_graded: number;
};

export function StartRunButton({
  assignmentId,
  disabled,
}: {
  assignmentId: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [tier, setTier] = useState("auto");
  const [runId, setRunId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const response = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
        const body = (await response.json()) as {
          run?: Progress;
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok || !body.run) {
          setError(body.error ?? "Could not read run progress");
          return;
        }
        setProgress(body.run);
        if (body.run.status === "completed" || body.run.status === "failed") {
          router.refresh();
          return;
        }
        timer = setTimeout(poll, 1200);
      } catch {
        if (!cancelled) setError("Could not reach the run progress endpoint");
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, router]);

  async function start() {
    setError(null);
    setStarting(true);
    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignmentId, tier }),
      });
      const body = (await response.json()) as {
        run?: { id: string };
        enqueued?: number;
        error?: string;
      };
      if (!response.ok || !body.run) {
        setError(body.error ?? "Could not start a grading run");
        return;
      }
      setRunId(body.run.id);
    } catch {
      setError("Could not reach the run endpoint");
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium text-muted" htmlFor="tier-select">
          Tier
        </label>
        <select
          id="tier-select"
          value={tier}
          onChange={(event) => setTier(event.target.value)}
          className="rounded border border-line bg-background px-2 py-1 text-sm"
        >
          <option value="auto">Auto (Claude → fallback)</option>
          <option value="fallback">Fallback (offline)</option>
          <option value="llm">Claude only</option>
        </select>
        <button
          type="button"
          onClick={start}
          disabled={disabled || starting}
          className="rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {starting ? "Starting…" : "Start AI grading"}
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {progress ? (
        <div className="mt-2 text-xs text-muted" aria-live="polite">
          <p className="font-medium text-ink">
            Run {progress.status} · {progress.graded}/{progress.total_jobs} graded
            {progress.failed_jobs > 0 ? ` · ${progress.failed_jobs} failed` : ""}
          </p>
          <p>
            done {progress.done_jobs} · queued {progress.queued_jobs} ·
            processing {progress.processing_jobs} · fallback{" "}
            {progress.fallback_graded}
          </p>
          {progress.status === "queued" || progress.status === "running" ? (
            <p className="mt-1">
              A worker must be running. Locally:{" "}
              <code className="rounded bg-background px-1">
                npm run worker
              </code>{" "}
              or{" "}
              <code className="rounded bg-background px-1">
                npm run grade:batch -- --assignment={assignmentId}
              </code>
              .
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
