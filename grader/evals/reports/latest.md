# RubricMark eval report

Generated: 2026-11-20T03:09:00+00:00

Dataset: 44 submissions · 8 criteria · 2 assignments.

The live Claude tier was **not measured** (no ANTHROPIC_API_KEY in the environment).

## Overall

| Tier | n | Exact | Adjacent ±1 | MAE | QWK | Note |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| fallback | 176 | 37.50% | 85.80% | 0.795 | 0.687 | Deterministic rubric-only scorer; no model call. |
| mock | 176 | 87.50% | 100.00% | 0.125 | 0.962 | Synthetic replay fixtures; NOT live API output. |
| llm | — | — | — | — | — | ANTHROPIC_API_KEY is not set; live Claude tier not measured. |

## Per criterion

### fallback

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

### mock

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

## Pipeline statistics

| Tier | p50 ms | p95 ms | Parse-failure rate | Invalid-span rate | Fallback rate | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| fallback | 1 | 1 | 0.00% | 0.00% | 100.00% | 0 |
| mock | 0 | 0 | 0.00% | 0.00% | 0.00% | 0 |

## Threshold check

Tier `fallback`: **PASS**.

| Scope | Metric | Measured | Requirement | Headroom | Status |
| --- | --- | ---: | ---: | ---: | --- |
| overall | adjacent_agreement | 85.80% | ≥ 82.00% | 3.80 pts | PASS |
| overall | mae | 0.795 | ≤ 0.900 | 0.104 | PASS |
| overall | qwk | 68.71% | ≥ 62.00% | 6.71 pts | PASS |
| Thesis & Position | adjacent_agreement | 95.45% | ≥ 90.00% | 5.45 pts | PASS |
| Thesis & Position | mae | 0.682 | ≤ 0.800 | 0.118 | PASS |
| Thesis & Position | qwk | 80.17% | ≥ 72.00% | 8.17 pts | PASS |
| Evidence & Support | adjacent_agreement | 77.27% | ≥ 72.00% | 5.27 pts | PASS |
| Evidence & Support | mae | 0.818 | ≤ 0.950 | 0.132 | PASS |
| Evidence & Support | qwk | 76.27% | ≥ 68.00% | 8.27 pts | PASS |
| Organization & Coherence | adjacent_agreement | 81.82% | ≥ 76.00% | 5.82 pts | PASS |
| Organization & Coherence | mae | 0.773 | ≤ 0.900 | 0.127 | PASS |
| Organization & Coherence | qwk | 74.79% | ≥ 66.00% | 8.79 pts | PASS |
| Conventions & Clarity | adjacent_agreement | 90.91% | ≥ 85.00% | 5.91 pts | PASS |
| Conventions & Clarity | mae | 0.727 | ≤ 0.850 | 0.123 | PASS |
| Conventions & Clarity | qwk | 63.52% | ≥ 55.00% | 8.52 pts | PASS |
| Claim & Audience | adjacent_agreement | 77.27% | ≥ 72.00% | 5.27 pts | PASS |
| Claim & Audience | mae | 1.046 | ≤ 1.150 | 0.104 | PASS |
| Claim & Audience | qwk | 47.13% | ≥ 40.00% | 7.13 pts | PASS |
| Use of Evidence | adjacent_agreement | 90.91% | ≥ 85.00% | 5.91 pts | PASS |
| Use of Evidence | mae | 0.636 | ≤ 0.720 | 0.084 | PASS |
| Use of Evidence | qwk | 76.32% | ≥ 68.00% | 8.32 pts | PASS |
| Counterargument | adjacent_agreement | 86.36% | ≥ 80.00% | 6.36 pts | PASS |
| Counterargument | mae | 0.773 | ≤ 0.900 | 0.127 | PASS |
| Counterargument | qwk | 67.96% | ≥ 60.00% | 7.96 pts | PASS |
| Language & Conventions | adjacent_agreement | 86.36% | ≥ 80.00% | 6.36 pts | PASS |
| Language & Conventions | mae | 0.909 | ≤ 1.020 | 0.111 | PASS |
| Language & Conventions | qwk | 23.43% | ≥ 18.00% | 5.43 pts | PASS |

## Provenance

Labels and their production method are documented in `grader/evals/data/README.md`. The mock tier replays synthetic fixtures built from those labels and is not live model output.
