#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { drainQueue, makePool, recoverStaleJobs } from "./lib/grading-queue.mjs";

loadEnv({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env"),
});
loadEnv();

function readArgs(argv) {
  const options = {
    assignmentId: null,
    concurrency: 8,
    tier: process.env.GRADER_TIER ?? "auto",
    verbose: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--assignment=")) options.assignmentId = arg.split("=")[1];
    else if (arg.startsWith("--concurrency=")) {
      options.concurrency = Math.max(1, Number(arg.split("=")[1]) || 1);
    } else if (arg.startsWith("--tier=")) options.tier = arg.split("=")[1];
    else if (arg === "--verbose") options.verbose = true;
  }
  if (!["auto", "llm", "fallback"].includes(options.tier)) {
    console.error(`Invalid --tier=${options.tier}; use auto, llm, or fallback.`);
    process.exit(2);
  }
  return options;
}

const options = readArgs(process.argv.slice(2));
if (!options.assignmentId) {
  console.error(
    "Usage: npm run grade:batch -- --assignment=<assignment-id> [--concurrency=8] [--tier=auto|llm|fallback]",
  );
  process.exit(2);
}

const pool = makePool(Math.max(4, options.concurrency + 2));
await recoverStaleJobs(pool);

const assignment = await pool.query(
  "select id, title from assignments where id = $1",
  [options.assignmentId],
);
if (assignment.rowCount === 0) {
  console.error(`Assignment ${options.assignmentId} not found.`);
  await pool.end();
  process.exit(2);
}

const rubric = await pool.query(
  "select id from rubrics where assignment_id = $1 and is_active limit 1",
  [options.assignmentId],
);
if (rubric.rowCount === 0) {
  console.error("This assignment has no active rubric. Author a rubric first.");
  await pool.end();
  process.exit(2);
}

const ungraded = await pool.query(
  `select count(*)::int as count
     from submissions s
    where s.assignment_id = $1
      and not exists (
        select 1 from grades g
         where g.submission_id = s.id and g.status = 'graded'
      )`,
  [options.assignmentId],
);

if ((ungraded.rows[0]?.count ?? 0) === 0) {
  console.log(
    `No ungraded submissions for "${assignment.rows[0].title}". Nothing to do.`,
  );
  await pool.end();
  process.exit(0);
}

const startedAt = Date.now();
const client = await pool.connect();
let run;
let enqueued = 0;
try {
  await client.query("begin");
  const inserted = await client.query(
    `insert into grade_runs
       (assignment_id, tier, prompt_version, model_version, status, created_by)
     values ($1, $2, $3, 'pending', 'queued', 'teacher')
     returning id, batch_id, tier, prompt_version, status`,
    [options.assignmentId, options.tier, process.env.PROMPT_VERSION ?? "v1"],
  );
  run = inserted.rows[0];

  const jobs = await client.query(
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
    [run.id, options.assignmentId],
  );
  enqueued = jobs.rowCount ?? 0;

  await client.query(
    `insert into audit_events (entity_type, entity_id, event_type, actor, payload)
     values ('grade_run', $1, 'run_created', 'teacher', $2::jsonb)`,
    [
      run.id,
      JSON.stringify({
        assignment_id: options.assignmentId,
        batch_id: run.batch_id,
        tier: run.tier,
        prompt_version: run.prompt_version,
        jobs_enqueued: enqueued,
        source: "grade:batch",
      }),
    ],
  );
  await client.query("commit");
} catch (error) {
  await client.query("rollback").catch(() => {});
  console.error(`Could not create run: ${error.message}`);
  client.release();
  await pool.end();
  process.exit(1);
}
client.release();

console.log(
  `Run ${run.id} created for "${assignment.rows[0].title}" ` +
    `(tier=${run.tier}, jobs=${enqueued}, concurrency=${options.concurrency}).`,
);

const stats = await drainQueue(pool, {
  concurrency: options.concurrency,
  runId: run.id,
  verbose: options.verbose,
});

const summary = await pool.query(
  `select
     count(*)::int as total,
     count(*) filter (where state = 'done')::int as succeeded,
     count(*) filter (where state = 'failed')::int as failed,
     count(*) filter (where attempts > 1)::int as retried,
     (select count(*)::int from grades g
       where g.run_id = $1 and g.tier_used = 'fallback') as fallback
   from jobs
   where run_id = $1`,
  [run.id],
);
const row = summary.rows[0];

const wallSeconds = (Date.now() - startedAt) / 1000;
const rate = wallSeconds > 0 ? row.succeeded / wallSeconds : 0;

console.log("—".repeat(56));
console.log(`Run:             ${run.id}`);
console.log(`Assignment:      ${assignment.rows[0].title}`);
console.log(`Total jobs:      ${row.total}`);
console.log(`Succeeded:       ${row.succeeded}`);
console.log(`Retried:         ${row.retried}`);
console.log(`Failed:          ${row.failed}`);
console.log(`Fallback tier:   ${row.fallback}`);
console.log(`Wall time:       ${wallSeconds.toFixed(2)} s`);
console.log(`Submissions/sec: ${rate.toFixed(2)}`);
console.log("—".repeat(56));

await pool.end();
process.exitCode = row.failed > 0 ? 1 : 0;
