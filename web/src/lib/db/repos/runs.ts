import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db/client";
import { ValidationError } from "@/lib/errors";
import { recordAuditEvent } from "./audit";

export type GradeRunRow = {
  id: string;
  assignment_id: string;
  batch_id: string;
  tier: string;
  prompt_version: string;
  model_version: string;
  status: string;
  created_by: string;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
};

export type RunProgressRow = GradeRunRow & {
  total_jobs: number;
  done_jobs: number;
  failed_jobs: number;
  queued_jobs: number;
  processing_jobs: number;
  retried_jobs: number;
  graded: number;
  fallback_graded: number;
  released: number;
};

export type CreateRunResult = {
  run: GradeRunRow;
  enqueued: number;
  reused: boolean;
};

function runColumns(): string {
  return `id, assignment_id, batch_id, tier, prompt_version, model_version, status,
          created_by, created_at, started_at, completed_at`;
}

async function enqueueJobs(
  client: PoolClient,
  runId: string,
  assignmentId: string,
): Promise<number> {
  const result = await client.query<{ id: string }>(
    `insert into jobs (run_id, submission_id)
     select $1, s.id
       from submissions s
      where s.assignment_id = $2
        and not exists (
          select 1 from grades g
           where g.submission_id = s.id and g.status = 'graded'
        )
     on conflict (run_id, submission_id) do nothing
     returning id`,
    [runId, assignmentId],
  );
  return result.rowCount ?? 0;
}

export async function createRunForAssignment(input: {
  assignmentId: string;
  tier: string;
  promptVersion: string;
  actor: string;
}): Promise<CreateRunResult> {
  return withTransaction(async (client) => {
    await client.query("select id from assignments where id = $1 for update", [
      input.assignmentId,
    ]);
    const assignment = await client.query<{ id: string }>(
      "select id from assignments where id = $1",
      [input.assignmentId],
    );
    if (assignment.rowCount === 0) {
      throw new ValidationError("Assignment not found.");
    }

    const rubric = await client.query<{ id: string }>(
      "select id from rubrics where assignment_id = $1 and is_active limit 1",
      [input.assignmentId],
    );
    if (rubric.rowCount === 0) {
      throw new ValidationError("Author and save a rubric before grading.");
    }

    const active = await client.query<GradeRunRow>(
      `select ${runColumns()}
         from grade_runs
        where assignment_id = $1 and status in ('queued', 'running')
        order by created_at desc
        limit 1
        for update`,
      [input.assignmentId],
    );

    if (active.rows[0]) {
      const enqueued = await enqueueJobs(client, active.rows[0].id, input.assignmentId);
      return { run: active.rows[0], enqueued, reused: true };
    }

    const inserted = await client.query<GradeRunRow>(
      `insert into grade_runs
         (assignment_id, tier, prompt_version, model_version, status, created_by)
       values ($1, $2, $3, 'pending', 'queued', $4)
       returning ${runColumns()}`,
      [input.assignmentId, input.tier, input.promptVersion, input.actor],
    );
    const run = inserted.rows[0];
    const enqueued = await enqueueJobs(client, run.id, input.assignmentId);

    if (enqueued === 0) {
      throw new ValidationError(
        "There are no ungraded submissions for this assignment.",
      );
    }

    await recordAuditEvent(client, {
      entityType: "grade_run",
      entityId: run.id,
      eventType: "run_created",
      actor: input.actor,
      payload: {
        assignment_id: input.assignmentId,
        batch_id: run.batch_id,
        tier: run.tier,
        prompt_version: run.prompt_version,
        jobs_enqueued: enqueued,
      },
    });

    return { run, enqueued, reused: false };
  });
}

export async function getRun(runId: string): Promise<GradeRunRow | null> {
  const result = await query<GradeRunRow>(
    `select ${runColumns()} from grade_runs where id = $1`,
    [runId],
  );
  return result.rows[0] ?? null;
}

export async function getRunProgress(
  runId: string,
): Promise<RunProgressRow | null> {
  const result = await query<RunProgressRow>(
    `select
       r.id, r.assignment_id, r.batch_id, r.tier, r.prompt_version, r.model_version,
       r.status, r.created_by, r.created_at, r.started_at, r.completed_at,
       coalesce(j.total_jobs, 0)::int as total_jobs,
       coalesce(j.done_jobs, 0)::int as done_jobs,
       coalesce(j.failed_jobs, 0)::int as failed_jobs,
       coalesce(j.queued_jobs, 0)::int as queued_jobs,
       coalesce(j.processing_jobs, 0)::int as processing_jobs,
       coalesce(j.retried_jobs, 0)::int as retried_jobs,
       (select count(*)::int from grades g where g.run_id = r.id) as graded,
       (select count(*)::int from grades g where g.run_id = r.id and g.tier_used = 'fallback') as fallback_graded,
       (select count(*)::int from grades g where g.run_id = r.id and g.released_at is not null) as released
     from grade_runs r
     left join (
       select
         run_id,
         count(*) as total_jobs,
         count(*) filter (where state = 'done') as done_jobs,
         count(*) filter (where state = 'failed') as failed_jobs,
         count(*) filter (where state = 'queued') as queued_jobs,
         count(*) filter (where state = 'processing') as processing_jobs,
         count(*) filter (where attempts > 1) as retried_jobs
       from jobs
       where run_id = $1
       group by run_id
     ) j on j.run_id = r.id
     where r.id = $1`,
    [runId],
  );
  return result.rows[0] ?? null;
}

export async function markRunRunning(runId: string): Promise<void> {
  await query(
    `update grade_runs
        set status = 'running', started_at = coalesce(started_at, now())
      where id = $1 and status = 'queued'`,
    [runId],
  );
}

export async function completeRunIfDone(
  client: PoolClient,
  runId: string,
): Promise<void> {
  const pending = await client.query<{ pending: number; done: number }>(
    `select
       count(*) filter (where state in ('queued', 'processing'))::int as pending,
       count(*) filter (where state = 'done')::int as done
     from jobs
     where run_id = $1`,
    [runId],
  );
  const row = pending.rows[0];
  if (!row || row.pending > 0) return;

  await client.query(
    `update grade_runs
        set status = $2,
            completed_at = now(),
            started_at = coalesce(started_at, now()),
            model_version = case
              when model_version = 'pending' then coalesce(
                (select g.model_version from grades g
                  where g.run_id = $1 order by g.created_at asc limit 1),
                model_version)
              else model_version
            end
      where id = $1 and status in ('queued', 'running')`,
    [runId, row.done > 0 ? "completed" : "failed"],
  );
}

export async function listRecentRuns(
  assignmentId: string,
): Promise<GradeRunRow[]> {
  const result = await query<GradeRunRow>(
    `select ${runColumns()}
       from grade_runs
      where assignment_id = $1
      order by created_at desc
      limit 5`,
    [assignmentId],
  );
  return result.rows;
}
