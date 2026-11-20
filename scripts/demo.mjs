#!/usr/bin/env node
/**
 * RubricMark demo.
 *
 * Ensures the schema and seed exist, creates submissions for the whole roster,
 * grades assignment 1 through the real worker, and prints deep links. If the
 * grader service is not already healthy, this script starts a local uvicorn
 * process for the duration of the demo.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { runMigrations } from "../db/migrate.mjs";
import { runSeed } from "../db/seed.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadEnv({ path: path.join(repoRoot, ".env") });
loadEnv();

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5433/rubricmark";
const graderUrl = (process.env.GRADER_URL ?? "http://127.0.0.1:8000").replace(
  /\/$/,
  "",
);
const webUrl = (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
const tier = process.env.GRADER_TIER ?? "auto";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function graderHealthy() {
  try {
    const response = await fetch(`${graderUrl}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true && body?.service === "grader";
  } catch {
    return false;
  }
}

let graderProcess = null;

async function ensureGrader() {
  if (await graderHealthy()) {
    console.log(`Grader already healthy at ${graderUrl}.`);
    return;
  }

  const port = new URL(graderUrl).port || "8000";
  const uvicorn = path.join(repoRoot, "grader", ".venv", "bin", "uvicorn");
  if (!existsSync(uvicorn)) {
    throw new Error(
      `No grader at ${graderUrl}, and ${uvicorn} does not exist.\n` +
        "Create it with: python3.12 -m venv grader/.venv && grader/.venv/bin/pip install -r grader/requirements.txt",
    );
  }

  console.log(`Starting the grader on port ${port} for the demo…`);
  graderProcess = spawn(uvicorn, ["app.main:app", "--port", port], {
    cwd: path.join(repoRoot, "grader"),
    stdio: "ignore",
    env: process.env,
  });

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await graderHealthy()) return;
    await sleep(250);
  }
  throw new Error(`The grader did not become healthy at ${graderUrl}.`);
}

function readDemoTexts() {
  const dataset = path.join(
    repoRoot,
    "grader",
    "evals",
    "data",
    "labeled_set.jsonl",
  );
  const rows = readFileSync(dataset, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line))
    .filter((row) => row.assignment === "a1");

  const pick = (tag) => rows.find((row) => row.tags.includes(tag))?.text;
  const texts = [
    pick("strong"),
    pick("mid"),
    pick("weak"),
    pick("off_topic"),
  ].filter(Boolean);

  if (texts.length < 4) {
    throw new Error("Could not load demo submissions from the eval dataset.");
  }
  return texts;
}

async function main() {
  await runMigrations(databaseUrl);
  await runSeed(databaseUrl);
  await ensureGrader();

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  let firstSubmission = null;

  try {
    const course = await client.query(
      "select id, name from courses order by created_at asc limit 1",
    );
    if (course.rowCount === 0) throw new Error("The seed produced no course.");

    const assignments = await client.query(
      "select id, title from assignments where course_id = $1 order by created_at asc",
      [course.rows[0].id],
    );
    const assignment = assignments.rows[0];
    if (!assignment) throw new Error("The seed produced no assignment.");

    const students = await client.query(
      "select id, name from students where course_id = $1 order by name asc",
      [course.rows[0].id],
    );
    const texts = readDemoTexts();

    let inserted = 0;
    for (const [index, student] of students.rows.entries()) {
      const result = await client.query(
        `insert into submissions (assignment_id, student_id, body)
         values ($1, $2, $3)
         on conflict (assignment_id, student_id) do nothing
         returning id`,
        [assignment.id, student.id, texts[index % texts.length]],
      );
      inserted += result.rowCount ?? 0;
    }

    console.log(
      `Demo roster: ${students.rowCount} students, ${inserted} new submission(s) added for "${assignment.title}".`,
    );

    const batch = spawnSync(
      process.execPath,
      [
        path.join(repoRoot, "web", "scripts", "grade-batch.mjs"),
        `--assignment=${assignment.id}`,
        "--concurrency=8",
        `--tier=${tier}`,
      ],
      {
        cwd: repoRoot,
        env: process.env,
        stdio: "inherit",
      },
    );
    if (batch.status !== 0) {
      throw new Error(`grade:batch exited with status ${batch.status}`);
    }

    const first = await client.query(
      `select g.submission_id, s.student_id
         from grades g
         join submissions s on s.id = g.submission_id
        where s.assignment_id = $1
        order by g.created_at asc
        limit 1`,
      [assignment.id],
    );
    firstSubmission = first.rows[0] ?? null;

    console.log("");
    console.log("RubricMark demo is ready.");
    console.log(`  Teacher roster:    ${webUrl}/teacher/assignments/${assignment.id}/submissions`);
    if (firstSubmission) {
      console.log(
        `  Teacher review:    ${webUrl}/teacher/submissions/${firstSubmission.submission_id}`,
      );
      console.log(
        `  Student feedback:  ${webUrl}/student/assignments/${assignment.id}/feedback`,
      );
      console.log(
        `  Switch to student: ${webUrl}/api/dev/session?role=student&student=${firstSubmission.student_id}&next=/student/assignments/${assignment.id}/feedback`,
      );
    }
    console.log(`  Student portal:    ${webUrl}/api/dev/session?role=student&next=/student`);
    console.log("");
    console.log(
      `Start the app with \`npm run dev\` (or open ${webUrl}) to use these links.`,
    );
    if (assignments.rows[1]) {
      console.log(
        `Second seeded assignment: ${assignments.rows[1].title} (${webUrl}/teacher/assignments/${assignments.rows[1].id}/rubric)`,
      );
    }
  } finally {
    await client.end();
    if (graderProcess) {
      graderProcess.kill("SIGTERM");
      graderProcess = null;
    }
  }
}

main().catch((error) => {
  if (graderProcess) graderProcess.kill("SIGTERM");
  console.error(error.message);
  process.exit(1);
});
