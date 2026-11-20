# RubricMark

RubricMark is an AI-assisted grading and feedback system for writing assignments. Teachers author versioned, criterion-level rubrics, run grading over a class roster, and review every AI score next to the exact spans of student text it cited before releasing feedback. Students submit free-text work and see a score, rationale, and highlighted evidence for each criterion, along with any teacher correction. Every score is rubric-driven and auditable (tier, prompt version, model version, latency, and full score history), and teacher overrides become labeled data for a Python eval harness that gates CI on per-criterion agreement.

## Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  /teacher: assignments · rubric editor · roster · review        │
│  /student: assignments · submit · released feedback             │
└───────────────────────────────┬─────────────────────────────────┘
                                │ RSC + server actions
┌───────────────────────────────▼─────────────────────────────────┐
│ Next.js 15 App Router (web/)                                    │
│  route handlers: /api/health · /api/runs · /api/runs/[id]       │
│  server actions: save rubric · submit work · override · release │
│  middleware: dev cookie role guard (hard 403)                   │
└───────────────────────────────┬─────────────────────────────────┘
                                │ pg (typed repositories, no ORM)
┌───────────────────────────────▼─────────────────────────────────┐
│ Postgres 16 (docker compose, host port 5433)                    │
│  rubrics/criteria · submissions · grade_runs · grades           │
│  criterion_scores · overrides · grade_labels · audit_events     │
│  jobs (durable queue)                                           │
└───────────────────────────────┬─────────────────────────────────┘
                                │ SELECT ... FOR UPDATE SKIP LOCKED
┌───────────────────────────────▼─────────────────────────────────┐
│ Worker (web/scripts/worker.mjs)                                 │
│  claims jobs, calls the grader, persists scores, retries        │
└───────────────────────────────┬─────────────────────────────────┘
                                │ HTTP /grade
┌───────────────────────────────▼─────────────────────────────────┐
│ FastAPI grading service (grader/)                               │
│  ClaudeClient ── Anthropic API (when a key is present)          │
│  FallbackGraderClient ── deterministic, no model call           │
│  MockGraderClient ── replay fixtures for tests/eval plumbing    │
│  span verification + point clamping + tier selection            │
└─────────────────────────────────────────────────────────────────┘

Eval harness (grader/evals/) ── labeled_set.jsonl ── tiers ── thresholds.json
                                    │                         │
                                    └──── latest.json/md ◄──── exit 1 on regression
```

### Schema

| Table | Why it exists |
| --- | --- |
| `schema_migrations` | Tracks applied SQL files and checksums so an old migration cannot be silently edited. |
| `courses` | Groups the roster and assignments. |
| `students` | Course roster identity used for submissions and feedback. |
| `assignments` | Prompt, instructions, due date, and suggested minimum length. |
| `rubrics` | Versioned rubric header; a partial unique index permits one active version per assignment. |
| `rubric_criteria` | Ordered criteria with max points and JSONB level descriptors. |
| `submissions` | Free-text student work; `unique (assignment_id, student_id)` makes double submission impossible. |
| `grade_runs` | A batch: assignment, tier, prompt version, model version, status, timestamps. |
| `grades` | One result per submission per run, including the tier actually used and release timestamp. |
| `criterion_scores` | Per-criterion points, rationale, cited spans (JSONB), and confidence. |
| `overrides` | Append-only teacher corrections with the prior points, note, actor, and timestamp. |
| `grade_labels` | Human ground truth for the eval harness; appended on every override. `grade_labels_latest` resolves the latest value per criterion. |
| `audit_events` | Append-only chronological history. A database trigger rejects UPDATE and DELETE. |
| `jobs` | Durable queue with attempts, last error, lock timestamp, and `unique (run_id, submission_id)` for idempotent enqueue. |

## How to run

### Prerequisites

- Node.js 22 or newer and npm
- Docker with Compose (Postgres 16 runs in a container)
- Python 3.12
- No API key is required. Everything below works offline.

### Setup

```bash
cp .env.example .env
npm install
python3.12 -m venv grader/.venv
grader/.venv/bin/pip install -r grader/requirements.txt

npm run db:up
npm run db:migrate
npm run db:seed
```

`npm run db:seed` prints the seed counts; the current seed is:

```
Seeded 1 course, 2 assignments (4 criteria each), and 30 students.
```

Run the two services in separate terminals:

```bash
npm run grader:dev   # FastAPI on :8000
npm run dev          # Next.js on :3000
```

If port 8000 is already in use, start uvicorn on another port and point the web
app and worker at it:

```bash
cd grader && GRADER_TIER=auto .venv/bin/uvicorn app.main:app --port 8100
GRADER_URL=http://127.0.0.1:8100 npm run dev
GRADER_URL=http://127.0.0.1:8100 npm run worker
```

### Demo walkthrough

With the grader running (or leaving it stopped — the demo starts it if needed):

```bash
npm run demo
```

The script migrates and seeds if needed, creates one submission for every
seeded student using four rotating sample essays, runs the real batch worker,
and prints teacher and student links. In this build it graded the full roster:

```
Demo roster: 30 students, 30 new submission(s) added for "The Case for a Four-Day School Week".
Run ... created for "The Case for a Four-Day School Week" (tier=auto, jobs=30, concurrency=8).
Total jobs:      30
Succeeded:       30
Retried:         0
Failed:          0
Fallback tier:   30
Wall time:       0.26 s
Submissions/sec: 117.65
```

Open the printed teacher link, review the cited spans, override a criterion,
release feedback, then switch to the student link to see the highlighted
feedback. `npm run db:reset && npm run demo` starts from an empty schema and was
used for the run above.

Useful commands:

| Command | What it does |
| --- | --- |
| `npm run db:up` / `db:down` | Start or stop Postgres 16 on host port 5433. |
| `npm run db:migrate` | Apply numbered `db/migrations/*.sql` files and record checksums. |
| `npm run db:seed` | Idempotently load the demo course, two assignments, and roster. |
| `npm run db:reset` | Drop the public schema, migrate, and seed from scratch. |
| `npm run grader:dev` | Run the FastAPI service with reload. |
| `npm run worker` | Run the continuous queue worker (concurrency via `--concurrency`). |
| `npm run worker -- --once` | Drain all currently queued jobs and exit. |
| `npm run grade:batch -- --assignment=<id> --concurrency=8` | Create a run, enqueue ungraded submissions, grade the queue, print a summary. |
| `npm run demo` | Seed demo submissions, grade the roster, print links. |
| `npm test` | Vitest unit/repository suite against a real test database. |
| `npm run test:e2e` | Playwright full-lifecycle test (starts its own servers on :8100 and :3100). |
| `npm run eval` / `make eval` | Run the eval harness and write `grader/evals/reports/latest.{json,md}`. |
| `npm run eval -- --check` | Enforce `grader/evals/thresholds.json`; exits non-zero on regression. |
| `npm run typecheck` | TypeScript strict `tsc --noEmit`. |

### Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Defaults to `postgres://postgres:postgres@localhost:5433/rubricmark`. |
| `GRADER_URL` | FastAPI base URL used by the worker. Defaults to `http://127.0.0.1:8000`. |
| `GRADER_TIER` | `auto`, `llm`, or `fallback`. `auto` tries Claude and falls back on failure. |
| `ANTHROPIC_API_KEY` | Optional. Blank means the Claude tier is unavailable and `auto` resolves to fallback. |
| `PROMPT_VERSION` | Stamped on every grade; `v1` is the only implemented builder. |
| `GRADER_FAIL_RATE` | Test-only failure injection for the FastAPI service, from 0 to 1. |

## Reliability design

**Tier selection.** `auto` calls Claude first and falls back to the deterministic
scorer on `GraderUnavailable` or a parse failure. `llm` fails loudly (HTTP 503).
`fallback` never calls a model. The mock replay tier is used only by the eval
harness and tests, and is labeled synthetic everywhere it appears. A
service-level `GRADER_TIER` overrides the requested tier when set to a fixed
value, which is what CI and the E2E test use.

**Retry and backoff.** The Claude client makes up to three attempts with
exponential backoff plus jitter, and retries both transport errors and invalid
JSON. The worker retries failed jobs up to three total attempts. Retries become
claimable again through a future `updated_at`, so backoff does not block other
jobs. After the third failure the job is marked `failed`, `last_error` is stored,
and a `job_failed` audit event is appended.

**Span verification.** Model citations are untrusted. Every quote is checked
against the submission text; wrong offsets are repaired, whitespace-only
differences are repaired to the exact substring, and anything that cannot be
located is dropped and counted. Points are clamped to the criterion maximum
before persistence. The fallback tier produces citations by the same shape and
passes through the same verifier.

**Idempotent enqueue.** The queue has `unique (run_id, submission_id)`, and the
run endpoint returns an existing queued/running run for the assignment while
enqueuing any newcomers with `ON CONFLICT DO NOTHING`. Clicking “Start” twice
does not duplicate work.

**Immutable rubric and audit trail.** A rubric that already has grades is never
edited: saving creates version N+1 and deactivates the old version. Audit events
are append-only at the database level, not just in the UI. Overrides write three
things in one transaction: the `overrides` row, a `grade_labels` row for the
eval harness, and an `audit_events` row.

## Results

All numbers below were produced in this build. Each block names the command that
produced it.

### Eval: fallback and synthetic mock replay

Command: `npm run eval -- --check` (writes `grader/evals/reports/latest.json` and
`latest.md`). Dataset: `44 submissions · 8 criteria · 2 assignments` (from the
same report). The live Claude tier was **not measured** because
`ANTHROPIC_API_KEY` was not set in this environment; the report records it as
skipped rather than guessing.

Overall (n = 176 criterion scores, 22 per criterion):

| Tier | n | Exact | Adjacent ±1 | MAE | QWK |
| --- | ---: | ---: | ---: | ---: | ---: |
| fallback | 176 | 37.50% | 85.80% | 0.795 | 0.687 |
| mock (synthetic replay, not live API) | 176 | 87.50% | 100.00% | 0.125 | 0.962 |

Fallback per criterion:

| Criterion | n | Exact | Adjacent ±1 | MAE | QWK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Thesis & Position | 22 | 36.36% | 95.45% | 0.682 | 0.802 |
| Evidence & Support | 22 | 40.91% | 77.27% | 0.818 | 0.763 |
| Organization & Coherence | 22 | 40.91% | 81.82% | 0.773 | 0.748 |
| Conventions & Clarity | 22 | 36.36% | 90.91% | 0.727 | 0.635 |
| Claim & Audience | 22 | 27.27% | 77.27% | 1.046 | 0.471 |
| Use of Evidence | 22 | 50.00% | 90.91% | 0.636 | 0.763 |
| Counterargument | 22 | 40.91% | 86.36% | 0.773 | 0.680 |
| Language & Conventions | 22 | 27.27% | 86.36% | 0.909 | 0.234 |

Mock replay per criterion (synthetic fixtures; this tier is derived from the
labels and validates plumbing, not model quality):

| Criterion | n | Exact | Adjacent ±1 | MAE | QWK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Thesis & Position | 22 | 81.82% | 100.00% | 0.182 | 0.944 |
| Evidence & Support | 22 | 90.91% | 100.00% | 0.091 | 0.977 |
| Organization & Coherence | 22 | 81.82% | 100.00% | 0.182 | 0.937 |
| Conventions & Clarity | 22 | 81.82% | 100.00% | 0.182 | 0.931 |
| Claim & Audience | 22 | 95.45% | 100.00% | 0.045 | 0.986 |
| Use of Evidence | 22 | 81.82% | 100.00% | 0.182 | 0.958 |
| Counterargument | 22 | 100.00% | 100.00% | 0.000 | 1.000 |
| Language & Conventions | 22 | 86.36% | 100.00% | 0.136 | 0.933 |

Pipeline statistics from the same report: fallback p50 = 1 ms, p95 = 1 ms,
parse-failure rate 0.00%, invalid-span rate 0.00%, fallback rate 100.00%, errors
0. Mock p50 = 0 ms, p95 = 0 ms, parse-failure 0.00%, invalid-span 0.00%,
fallback 0.00%, errors 0.

To exercise the live tier when a key is available:

```bash
export ANTHROPIC_API_KEY=...
cd grader && .venv/bin/python -m evals.run_eval --tiers fallback,mock,llm
```

The harness marks that run as live only if the LLM tier actually completed.

### Batch grading

Clean full-roster run, command `npm run db:reset && npm run demo` (the demo
starts the grader if needed and calls `grade-batch` with concurrency 8):

| Jobs | Succeeded | Retried | Failed | Fallback tier | Wall time | Submissions/sec |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 30 | 0 | 0 | 30 | 0.26 s | 117.65 |

Forced-failure run: the grader was started with `GRADER_FAIL_RATE=0.4`, then:

```bash
npm run grade:batch -- --assignment=22222222-2222-4222-8222-222222222222 --concurrency=8 --tier=auto
```

| Jobs | Succeeded | Retried | Failed | Fallback tier | Wall time | Submissions/sec |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 9 | 6 | 1 | 9 | 1.17 s | 7.73 |

The failed job was checked with:

```bash
docker exec rubricmark-db psql -U postgres -d rubricmark \
  -c "select state, attempts, last_error from jobs where state='failed';"
```

It showed `state=failed`, `attempts=3`, and
`Grader responded 503: {"detail":"Injected grading failure (GRADER_FAIL_RATE)"}`.
This run demonstrates all three paths in one batch: successful auto-mode
fallback, retries after transient 503s, and terminal failure after three
attempts.

### Tests

| Suite | Command | Result | Reported runtime |
| --- | --- | --- | ---: |
| Vitest (5 files) | `npm test` | 30 passed | 1.38 s |
| pytest | `cd grader && pytest -q` | 45 passed, 1 warning | 0.22 s |
| Playwright | `npm run test:e2e` | 1 passed (full lifecycle) | 4.2 s test, 15.0 s total |

`npm run typecheck` also passes with TypeScript strict mode. The Playwright run
starts its own grader on :8100 and Next.js production server on :3100, resets and
seeds Postgres, authors a rubric, submits as a student, drains the queue with the
real worker, overrides a criterion, releases feedback, and verifies the student
view and the audit trail.

### CI thresholds and headroom

The gate in `grader/evals/thresholds.json` is enforced by
`npm run eval -- --check` (27 checks) and by the `eval-gate` CI job. It passed.
Floors are minimums; MAE limits are ceilings.

| Criterion | Adjacent floor / measured / headroom | MAE ceiling / measured / headroom | QWK floor / measured / headroom |
| --- | --- | --- | --- |
| Overall | 82.00% / 85.80% / +3.80 pts | 0.900 / 0.795 / 0.104 | 62.00% / 68.71% / +6.71 pts |
| Thesis & Position | 90.00% / 95.45% / +5.45 pts | 0.800 / 0.682 / 0.118 | 72.00% / 80.17% / +8.17 pts |
| Evidence & Support | 72.00% / 77.27% / +5.27 pts | 0.950 / 0.818 / 0.132 | 68.00% / 76.27% / +8.27 pts |
| Organization & Coherence | 76.00% / 81.82% / +5.82 pts | 0.900 / 0.773 / 0.127 | 66.00% / 74.79% / +8.79 pts |
| Conventions & Clarity | 85.00% / 90.91% / +5.91 pts | 0.850 / 0.727 / 0.123 | 55.00% / 63.52% / +8.52 pts |
| Claim & Audience | 72.00% / 77.27% / +5.27 pts | 1.150 / 1.046 / 0.104 | 40.00% / 47.13% / +7.13 pts |
| Use of Evidence | 85.00% / 90.91% / +5.91 pts | 0.720 / 0.636 / 0.084 | 68.00% / 76.32% / +8.32 pts |
| Counterargument | 80.00% / 86.36% / +6.36 pts | 0.900 / 0.773 / 0.127 | 60.00% / 67.96% / +7.96 pts |
| Language & Conventions | 80.00% / 86.36% / +6.36 pts | 1.020 / 0.909 / 0.111 | 18.00% / 23.43% / +5.43 pts |

These are measured values from the report, not targets. The smallest
adjacent-agreement headroom is 5.27 points; the smallest MAE headroom is 0.084;
the smallest QWK headroom is 5.43 points.

## Testing the failure path yourself

```bash
# Terminal 1: force failures in the grader
cd grader
GRADER_FAIL_RATE=0.4 .venv/bin/uvicorn app.main:app --port 8100

# Terminal 2
GRADER_URL=http://127.0.0.1:8100 npm run grade:batch \
  -- --assignment=22222222-2222-4222-8222-222222222222 --concurrency=8 --tier=auto
```

The batch summary prints retries and failures. Inspect `jobs.last_error` for the
final error. Removing `GRADER_FAIL_RATE` restores normal service.

## Limitations and next steps

- **The labels are synthetic.** The 44 eval submissions were authored by the
  build author against the rubric; they are not real student work or real teacher
  grades. They exercise stratification (strong, mid, weak, off-topic, too short,
  empty, adversarial) but cannot estimate a production error rate. The method and
  limitations are documented in `grader/evals/data/README.md`.
- **The live Claude tier was not measured.** No `ANTHROPIC_API_KEY` was present
  in this environment, so the README reports no live-API numbers. With a key, run
  the harness with the `llm` tier; it records the row as live.
- **The mock tier is not evidence of quality.** Its fixtures are generated from
  the human labels with a documented deterministic perturbation, so its 100%
  adjacent agreement is expected by construction. It exists to validate parsing,
  span verification, and reporting.
- **The fallback is a heuristic, not a model.** It is weakest on Claim & Audience
  (QWK 0.471) and Language & Conventions (QWK 0.234). Those floors are set low
  deliberately; raising them requires either a better heuristic or using the live
  tier for those criteria.
- **The demo identities are not authentication.** Roles and student selection
  are development cookies (`x-rubricmark-role`, `x-rubricmark-student`) with a
  hard middleware 403 for the wrong role. A production deployment needs real
  authentication, per-teacher accounts, and course-level authorization.
- **No file uploads or rich text.** Submissions are plain text, as specified.
  PDFs/DOCX and inline comments are natural next steps.
- **The queue is polled and single-service.** Jobs use `SKIP LOCKED` and can run
  with several worker processes, but there is no dead-letter UI or scheduler.
  The worker recovers jobs stuck in `processing` for more than five minutes.
- **Rubric editing is intentionally narrow.** There is no rubric import/export
  or department-wide template library yet; criteria and descriptors are edited
  directly.
- **Eval labels live outside the product DB.** Real teacher overrides are
  captured in `grade_labels`; exporting those rows into the JSONL shape is the
  path to replacing the synthetic set with production labels.
