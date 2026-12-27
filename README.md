# RubricMark

RubricMark grades student writing against a teacher's rubric with an LLM. For each criterion the model gives a score, a
reason, and quotes from the essay, and the teacher sees those quotes highlighted in the text. The teacher can change any
score before the student sees it, and every change is kept.

The model runs on DeepSeek's API. Everything else runs on a laptop.

## Results

The test set has 44 made-up essays and 176 scores from 0 to 4. The reference scores were also made for this project, and
**no teacher checked them**. All three rows use the same essays.

| Grader | Scores | Exact match | Within 1 point | Mean error | QWK | Source |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| **Live model** | 528 | 59.9% | 97.7% | 0.426 | 0.862 | `deepseek-flash`, 3 runs per essay |
| Fallback | 176 | 37.5% | 85.8% | 0.795 | 0.687 | fixed rules, no model |
| Mock | 176 | 87.5% | 100.0% | 0.125 | 0.962 | synthetic: made from the reference scores |

QWK (quadratic weighted kappa) measures agreement and punishes large misses more: 1 is perfect, 0 is chance. The mock row
only shows that the test harness works.

The live model took 2.5 s per essay (median, 3.1 s at p95) and cost $0.47 per 1,000 essays. All 132 calls returned valid
output on the first try.

Live model per criterion:

| Criterion | n | Exact | Adjacent ±1 | MAE | QWK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Thesis & Position | 66 | 72.73% | 100.00% | 0.273 | 0.920 |
| Evidence & Support | 66 | 77.27% | 100.00% | 0.227 | 0.939 |
| Organization & Coherence | 66 | 59.09% | 100.00% | 0.409 | 0.880 |
| Conventions & Clarity | 66 | 28.79% | 95.45% | 0.773 | 0.688 |
| Claim & Audience | 66 | 69.70% | 95.45% | 0.348 | 0.862 |
| Use of Evidence | 66 | 66.67% | 95.45% | 0.379 | 0.891 |
| Counterargument | 66 | 69.70% | 100.00% | 0.303 | 0.921 |
| Language & Conventions | 66 | 34.85% | 95.45% | 0.697 | 0.698 |

The model is too generous on grammar and style: "Conventions" came out 0.77 points too high on average and "Language"
0.61. Most misses of 2 points were off-topic or one-sentence essays. The reference gives them 0, while the model gives
credit for what is there. One essay tells the grader to award full marks, and it got 0 in every run.

### Do the quotes hold up?

I took 30 random scores from the live run, with 68 quotes.

| Check | Result |
| --- | ---: |
| Quote is in the essay, at the saved position | 68 of 68 |
| Quotes support the score | 27 of 30 |

Code did the first check. A second AI model (`deepseek-v4-pro`) did the other one, and no person reviewed it. Two of the
three failures were very low scores, where the essay has little to quote. Before this check, the service had already
dropped the quotes that it could not find in an essay: 0.27% of all quotes.

I found and fixed two bugs in the highlighting:
- An emoji before a quote moved the highlight, because Python and JavaScript count emoji differently.
- A quote with straight quote marks was dropped if the essay used curly ones.

Files: `grader/evals/reports/live.json` (every live answer), `spans.json` (the quote check), `latest.md` (all tables).

## Validated and not validated

Validated:
- Live grading with `deepseek-flash`, and the quote check above.
- The full path in CI with the fallback grader: write a rubric, submit, grade, change a score, release, view as student.
- Retries: with failures injected on purpose, jobs were retried and marked as failed after three tries.

Not validated:
- Agreement with real teachers on real student work.
- Claude models. The code supports them, but I have not run them.
- Many users at once.

## How it works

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
│  live client ── Anthropic API or DeepSeek (needs a key)         │
│  FallbackGraderClient ── deterministic, no model call           │
│  MockGraderClient ── replay fixtures for tests/eval plumbing    │
│  span verification + point clamping + tier selection            │
└─────────────────────────────────────────────────────────────────┘

Eval harness (grader/evals/) ── labeled_set.jsonl ── tiers ── thresholds.json
                                    │                         │
                                    └──── latest.json/md ◄──── exit 1 on regression
```

- **Tiers.** `auto` tries the model and uses the fallback rules if it fails. `llm` returns an error instead. Each grade
  stores which one was used.
- **Quotes are checked.** A quote that is not in the essay is dropped and counted. Scores are limited to the maximum.
- **Queue.** Jobs live in Postgres. Pressing "Start" twice does not grade an essay twice.
- **History.** A rubric with grades is never edited; saving makes a new version. The database rejects changes to the audit
  log.

## How to run

You need Node.js 22, Python 3.12 and Docker.

```bash
cp .env.example .env
npm install
python3.12 -m venv grader/.venv
grader/.venv/bin/pip install -r grader/requirements.txt
npm run db:up && npm run db:migrate && npm run db:seed

npm run grader:dev   # grading service on :8000
npm run dev          # website on :3000, in a second terminal
npm run demo         # grades 30 sample essays and prints links
```

This works without a key and uses the fallback. For live grading, set `ANTHROPIC_API_KEY` in `.env`. For DeepSeek, also set
`ANTHROPIC_BASE_URL` and `GRADER_MODEL` as shown in `.env.example`.

| Command | What it does |
| --- | --- |
| `npm test` | website and database tests |
| `cd grader && .venv/bin/pytest -q` | grading service tests |
| `npm run test:e2e` | browser test of the full path |
| `npm run eval -- --check` | rebuild the tables and check the limits in `thresholds.json` |
| `npm run eval -- --live` | call the model again (about $0.06) |

`GRADER_FAIL_RATE=0.4` makes the grading service fail at random, to try the retries.

## Limitations

- The essays are made up and clearly strong or weak, so real student work will be harder.
- The CI limits cover the fallback only, not the live model.
- The prompt asks for a quote even when something is missing from the essay, so some quotes under a 0 say little.
- The fallback is weak at judging style (QWK 0.23).
- Roles are a development cookie, not a login. It needs real accounts before anyone uses it.
- Text only: no PDF or Word files.

## What I learned

- TODO
- TODO
- TODO
