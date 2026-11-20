import pg from "pg";

export const DEFAULT_DATABASE_URL =
  "postgres://postgres:postgres@localhost:5433/rubricmark";

export function databaseUrl() {
  return process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
}

export function graderUrl() {
  return (process.env.GRADER_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
}

export function makePool(max = 10) {
  return new pg.Pool({ connectionString: databaseUrl(), max });
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Recover jobs abandoned by a crashed worker. Safe to run repeatedly.
 */
export async function recoverStaleJobs(pool) {
  const result = await pool.query(
    `update jobs
        set state = 'queued', locked_at = null, updated_at = now()
      where state = 'processing'
        and locked_at < now() - interval '5 minutes'`,
  );
  return result.rowCount ?? 0;
}

/**
 * Atomic claim using FOR UPDATE SKIP LOCKED, so concurrent workers never take
 * the same job. Retried jobs wait in updated_at before becoming claimable.
 */
export async function claimJob(pool, runId = null) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query(
      `select j.id, j.run_id, j.submission_id, j.attempts,
              gr.assignment_id, gr.tier, gr.prompt_version
         from jobs j
         join grade_runs gr on gr.id = j.run_id
        where j.state = 'queued'
          and j.updated_at <= now()
          and ($1::uuid is null or j.run_id = $1::uuid)
        order by j.updated_at asc, j.created_at asc
        for update of j skip locked
        limit 1`,
      [runId],
    );
    const job = result.rows[0];
    if (!job) {
      await client.query("commit");
      return null;
    }

    await client.query(
      `update jobs
          set state = 'processing', attempts = attempts + 1,
              locked_at = now(), updated_at = now()
        where id = $1`,
      [job.id],
    );
    await client.query(
      `update grade_runs
          set status = 'running', started_at = coalesce(started_at, now())
        where id = $1 and status = 'queued'`,
      [job.run_id],
    );
    await client.query("commit");
    return { ...job, attempt: job.attempts + 1 };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function loadJobContext(pool, submissionId) {
  const result = await pool.query(
    `select
       s.id as submission_id,
       s.body,
       s.assignment_id,
       a.title as assignment_title,
       a.min_words,
       json_agg(
         json_build_object(
           'id', rc.id,
           'name', rc.name,
           'description', rc.description,
           'max_points', rc.max_points,
           'level_descriptors', rc.level_descriptors
         )
         order by rc.position
       ) as criteria
     from submissions s
     join assignments a on a.id = s.assignment_id
     join rubrics r on r.assignment_id = a.id and r.is_active
     join rubric_criteria rc on rc.rubric_id = r.id
     where s.id = $1
     group by s.id, s.body, s.assignment_id, a.title, a.min_words`,
    [submissionId],
  );
  const context = result.rows[0];
  if (!context) {
    throw new Error(`Submission ${submissionId} has no active rubric`);
  }
  context.criteria = (context.criteria ?? []).map((criterion) => ({
    ...criterion,
    max_points: Number(criterion.max_points),
  }));
  return context;
}

export async function callGrader(context, job) {
  const payload = {
    submission_id: context.submission_id,
    submission_text: context.body,
    rubric: context.criteria,
    prompt_version: job.prompt_version || process.env.PROMPT_VERSION || "v1",
    tier: job.tier || process.env.GRADER_TIER || "auto",
    min_words: context.min_words,
    assignment_title: context.assignment_title,
  };

  const response = await fetch(`${graderUrl()}/grade`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180_000),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Grader responded ${response.status}: ${text.slice(0, 300)}`,
    );
  }
  return response.json();
}

async function markJobDone(client, jobId) {
  await client.query(
    `update jobs
        set state = 'done', locked_at = null, last_error = null, updated_at = now()
      where id = $1`,
    [jobId],
  );
}

async function completeRunIfDone(client, runId) {
  const pending = await client.query(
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

export async function persistGrade(pool, job, context, result) {
  const client = await pool.connect();
  try {
    await client.query("begin");

    const existing = await client.query(
      "select id, released_at from grades where run_id = $1 and submission_id = $2",
      [job.run_id, job.submission_id],
    );
    if (existing.rows[0]?.released_at) {
      await markJobDone(client, job.id);
      await completeRunIfDone(client, job.run_id);
      await client.query("commit");
      return { skipped: true, tierUsed: null };
    }

    const confidence =
      result.criteria.length > 0
        ? Number(
            (
              result.criteria.reduce(
                (sum, criterion) => sum + (criterion.confidence ?? 0),
                0,
              ) / result.criteria.length
            ).toFixed(3),
          )
        : null;

    const grade = await client.query(
      `insert into grades
         (run_id, submission_id, status, tier_used, prompt_version, model_version,
          total_points, max_points, confidence, latency_ms)
       values ($1, $2, 'graded', $3, $4, $5, $6, $7, $8, $9)
       on conflict (run_id, submission_id) do update set
         status = excluded.status,
         tier_used = excluded.tier_used,
         prompt_version = excluded.prompt_version,
         model_version = excluded.model_version,
         total_points = excluded.total_points,
         max_points = excluded.max_points,
         confidence = excluded.confidence,
         latency_ms = excluded.latency_ms
       returning id`,
      [
        job.run_id,
        job.submission_id,
        result.tier_used,
        result.prompt_version,
        result.model_version,
        result.total_points,
        result.max_points,
        confidence,
        result.latency_ms,
      ],
    );
    const gradeId = grade.rows[0].id;

    await client.query("delete from criterion_scores where grade_id = $1", [
      gradeId,
    ]);

    const byId = new Map(
      result.criteria.map((criterion) => [criterion.criterion_id, criterion]),
    );
    if (byId.size !== context.criteria.length) {
      throw new Error(
        `Grader returned ${byId.size} criteria, expected ${context.criteria.length}`,
      );
    }

    const auditScores = [];
    for (const criterion of context.criteria) {
      const score = byId.get(criterion.id);
      if (!score) {
        throw new Error(`Grader omitted criterion ${criterion.id}`);
      }
      await client.query(
        `insert into criterion_scores
           (grade_id, criterion_id, points, rationale, cited_spans, confidence)
         values ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          gradeId,
          criterion.id,
          score.points,
          score.rationale ?? "",
          JSON.stringify(score.cited_spans ?? []),
          score.confidence ?? null,
        ],
      );
      auditScores.push({
        criterion_id: criterion.id,
        criterion_name: criterion.name,
        points: score.points,
        max_points: criterion.max_points,
        cited_spans: (score.cited_spans ?? []).length,
      });
    }

    await client.query(
      `insert into audit_events (entity_type, entity_id, event_type, actor, payload)
       values ('grade', $1, 'grade_completed', 'worker', $2::jsonb)`,
      [
        gradeId,
        JSON.stringify({
          submission_id: job.submission_id,
          run_id: job.run_id,
          tier_used: result.tier_used,
          prompt_version: result.prompt_version,
          model_version: result.model_version,
          total_points: result.total_points,
          max_points: result.max_points,
          latency_ms: result.latency_ms,
          parse_failures: result.parse_failures ?? 0,
          invalid_spans: result.invalid_spans ?? 0,
          criterion_scores: auditScores,
        }),
      ],
    );

    await client.query(
      `update grade_runs
          set prompt_version = $2,
              model_version = case when model_version = 'pending' then $3 else model_version end
        where id = $1`,
      [job.run_id, result.prompt_version, result.model_version],
    );

    await markJobDone(client, job.id);
    await completeRunIfDone(client, job.run_id);
    await client.query("commit");
    return { skipped: false, tierUsed: result.tier_used };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function failJob(pool, job, error, maxAttempts = 3) {
  const message = error instanceof Error ? error.message : String(error);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const retry = job.attempt < maxAttempts;
    if (retry) {
      const delaySeconds = 0.25 * 2 ** (job.attempt - 1);
      await client.query(
        `update jobs
            set state = 'queued', last_error = $2, locked_at = null,
                updated_at = now() + make_interval(secs => $3)
          where id = $1`,
        [job.id, message.slice(0, 2000), delaySeconds],
      );
    } else {
      await client.query(
        `update jobs
            set state = 'failed', last_error = $2, locked_at = null, updated_at = now()
          where id = $1`,
        [job.id, message.slice(0, 2000)],
      );
      await client.query(
        `insert into audit_events (entity_type, entity_id, event_type, actor, payload)
         values ('grade_run', $1, 'job_failed', 'worker', $2::jsonb)`,
        [
          job.run_id,
          JSON.stringify({
            job_id: job.id,
            submission_id: job.submission_id,
            attempts: job.attempt,
            last_error: message.slice(0, 2000),
          }),
        ],
      );
    }
    await completeRunIfDone(client, job.run_id);
    await client.query("commit");
    return { retried: retry, attempts: job.attempt, delaySeconds: retry ? 0.25 * 2 ** (job.attempt - 1) : 0 };
  } catch (caught) {
    await client.query("rollback").catch(() => {});
    throw caught;
  } finally {
    client.release();
  }
}

export async function pendingJobCount(pool, runId = null) {
  const result = await pool.query(
    `select count(*)::int as pending
       from jobs
      where state in ('queued', 'processing')
        and ($1::uuid is null or run_id = $1::uuid)`,
    [runId],
  );
  return result.rows[0]?.pending ?? 0;
}

export async function processOne(pool, job, stats, verbose) {
  stats.claimed += 1;
  let context;
  try {
    context = await loadJobContext(pool, job.submission_id);
    const result = await callGrader(context, job);
    const outcome = await persistGrade(pool, job, context, result);
    stats.succeeded += 1;
    if (outcome.tierUsed === "fallback") stats.fallback += 1;
    if (job.attempt > 1) stats.retried.add(job.id);
    if (verbose) {
      console.log(
        `  graded ${job.submission_id.slice(0, 8)} (${outcome.tierUsed}, attempt ${job.attempt})`,
      );
    }
    return true;
  } catch (error) {
    const outcome = await failJob(pool, job, error);
    if (outcome.retried) {
      stats.retried.add(job.id);
      stats.retryEvents += 1;
      if (verbose) {
        console.log(
          `  retry ${job.submission_id.slice(0, 8)} attempt ${job.attempt}/${3}: ${error.message.slice(0, 120)}`,
        );
      }
    } else {
      stats.failed += 1;
      if (job.attempt > 1) stats.retried.add(job.id);
      if (verbose) {
        console.log(
          `  FAILED ${job.submission_id.slice(0, 8)} after ${job.attempt} attempts: ${error.message.slice(0, 160)}`,
        );
      }
    }
    return false;
  }
}

function newStats() {
  return {
    claimed: 0,
    succeeded: 0,
    failed: 0,
    fallback: 0,
    retried: new Set(),
    retryEvents: 0,
  };
}

/**
 * Drain the queue (or one run) with N concurrent loops. Loops wait while queued
 * work exists but is in a backoff window; they exit only when nothing is left.
 */
export async function drainQueue(pool, options = {}) {
  const {
    concurrency = 8,
    runId = null,
    verbose = false,
    pollMs = 150,
  } = options;
  const stats = newStats();

  const loop = async () => {
    for (;;) {
      const job = await claimJob(pool, runId);
      if (!job) {
        const pending = await pendingJobCount(pool, runId);
        if (pending > 0) {
          await sleep(pollMs);
          continue;
        }
        return;
      }
      await processOne(pool, job, stats, verbose);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => loop()));
  return stats;
}

export function emptyStats() {
  return newStats();
}
