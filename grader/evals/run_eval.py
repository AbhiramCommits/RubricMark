"""RubricMark eval harness.

Grades the labeled set under each requested tier and reports per-criterion and
overall agreement, MAE, and quadratic-weighted kappa, plus pipeline statistics.
`--check` enforces grader/evals/thresholds.json and exits non-zero on a breach.

Run from the grader directory:
    .venv/bin/python -m evals.run_eval --check
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from app.clients.claude import ClaudeGraderClient
from app.clients.fallback import FallbackGraderClient
from app.clients.mock import MockGraderClient
from app.grading import Grader
from app.schemas import GradeRequest, RubricCriterion

EVAL_DIR = Path(__file__).resolve().parent
DATA_DIR = EVAL_DIR / "data"
REPORT_DIR = EVAL_DIR / "reports"
DEFAULT_THRESHOLDS = EVAL_DIR / "thresholds.json"
LIVE_RESULTS = REPORT_DIR / "live.json"
DEFAULT_FIXTURES = EVAL_DIR / "fixtures" / "replay.json"

TIER_DESCRIPTIONS = {
    "fallback": "Deterministic rubric-only scorer; no model call.",
    "mock": "Synthetic replay fixtures; NOT live API output.",
    "llm": "Live model.",
}

# US dollars per million tokens for deepseek-flash, off-peak on 2026-12-27.
PRICE = {"input": 0.15, "cached": 0.003, "output": 0.60}


@dataclass
class Observation:
    submission_id: str
    criterion_id: str
    criterion_name: str
    assignment: str
    human: int
    predicted: int
    max_points: int


@dataclass
class SubmissionRun:
    submission_id: str
    latency_ms: int
    tier_used: str
    parse_failures: int
    invalid_spans: int
    valid_spans: int
    error: str | None = None


def load_dataset(limit: int | None = None) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    rubrics = json.loads((DATA_DIR / "rubrics.json").read_text(encoding="utf-8"))
    rows = [
        json.loads(line)
        for line in (DATA_DIR / "labeled_set.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if limit:
        rows = rows[:limit]
    return rubrics, rows


def quadratic_weighted_kappa(
    actual: list[int], predicted: list[int], maximum: int
) -> float:
    size = maximum + 1
    if not actual:
        return 0.0
    observed = np.zeros((size, size), dtype=float)
    for truth, guess in zip(actual, predicted, strict=True):
        observed[max(0, min(maximum, truth)), max(0, min(maximum, guess))] += 1

    row_sums = observed.sum(axis=1)
    col_sums = observed.sum(axis=0)
    total = observed.sum()
    expected = np.outer(row_sums, col_sums) / total

    indexes = np.arange(size)
    weights = (indexes[:, None] - indexes[None, :]) ** 2 / max(1, (size - 1) ** 2)
    denominator = float((weights * expected).sum())
    numerator = float((weights * observed).sum())
    if denominator == 0:
        return 1.0 if numerator == 0 else 0.0
    return 1.0 - numerator / denominator


def agreement_metrics(
    observations: list[Observation], maximum: int
) -> dict[str, float | int]:
    if not observations:
        return {
            "n": 0,
            "exact_agreement": 0.0,
            "adjacent_agreement": 0.0,
            "mae": 0.0,
            "qwk": 0.0,
        }
    human = [item.human for item in observations]
    predicted = [item.predicted for item in observations]
    n = len(observations)
    exact = sum(1 for a, b in zip(human, predicted, strict=True) if a == b) / n
    adjacent = (
        sum(1 for a, b in zip(human, predicted, strict=True) if abs(a - b) <= 1) / n
    )
    mae = sum(abs(a - b) for a, b in zip(human, predicted, strict=True)) / n
    return {
        "n": n,
        "exact_agreement": round(exact, 4),
        "adjacent_agreement": round(adjacent, 4),
        "mae": round(mae, 4),
        "qwk": round(quadratic_weighted_kappa(human, predicted, maximum), 4),
    }


def run_tier(
    tier: str,
    rubrics: dict[str, Any],
    rows: list[dict[str, Any]],
    fixtures: Path,
) -> tuple[list[Observation], list[SubmissionRun], str | None]:
    if tier == "fallback":
        grader = Grader(
            fallback_client=FallbackGraderClient(), default_tier="fallback"
        )
        note = None
    elif tier == "mock":
        grader = Grader(
            mock_client=MockGraderClient.from_path(fixtures), default_tier="mock"
        )
        note = None
    elif tier == "llm":
        raise ValueError("Use --live to call the model")
    else:
        raise ValueError(f"Unknown tier {tier}")

    observations: list[Observation] = []
    pipeline: list[SubmissionRun] = []

    for row in rows:
        assignment = rubrics[row["assignment"]]
        criteria = [RubricCriterion(**item) for item in assignment["criteria"]]
        request = GradeRequest(
            submission_id=row["submission_id"],
            submission_text=row["text"],
            rubric=criteria,
            prompt_version="v1",
            tier=tier,  # type: ignore[arg-type]
            min_words=assignment["min_words"],
            assignment_title=assignment["title"],
        )
        try:
            response = grader.grade(request)
        except Exception as exc:  # a failed submission is a pipeline error
            pipeline.append(
                SubmissionRun(
                    submission_id=row["submission_id"],
                    latency_ms=0,
                    tier_used="error",
                    parse_failures=0,
                    invalid_spans=0,
                    valid_spans=0,
                    error=f"{type(exc).__name__}: {exc}",
                )
            )
            continue

        by_id = {item.criterion_id: item for item in response.criteria}
        for index, criterion in enumerate(assignment["criteria"]):
            score = by_id.get(criterion["id"])
            if score is None:
                continue
            maximum = int(round(criterion["max_points"]))
            predicted = int(round(max(0.0, min(float(maximum), score.points))))
            observations.append(
                Observation(
                    submission_id=row["submission_id"],
                    criterion_id=criterion["id"],
                    criterion_name=criterion["name"],
                    assignment=row["assignment"],
                    human=int(row["human"][index]),
                    predicted=predicted,
                    max_points=maximum,
                )
            )

        pipeline.append(
            SubmissionRun(
                submission_id=row["submission_id"],
                latency_ms=response.latency_ms,
                tier_used=response.tier_used,
                parse_failures=response.parse_failures,
                invalid_spans=response.invalid_spans,
                valid_spans=sum(len(item.cited_spans) for item in response.criteria),
            )
        )

    return observations, pipeline, note


def run_live(rubrics: dict[str, Any], rows: list[dict[str, Any]], repeats: int) -> None:
    """Grade every submission with the real model and save all answers to live.json."""

    def grade(job: tuple[int, dict[str, Any]]) -> dict[str, Any]:
        repeat, row = job
        usage: list[Any] = []
        client = ClaudeGraderClient(on_usage=usage.append)
        assignment = rubrics[row["assignment"]]
        request = GradeRequest(
            submission_id=row["submission_id"],
            submission_text=row["text"],
            rubric=[RubricCriterion(**item) for item in assignment["criteria"]],
            tier="llm",
            min_words=assignment["min_words"],
            assignment_title=assignment["title"],
        )
        result: dict[str, Any] = {"repeat": repeat, "submission_id": row["submission_id"]}
        try:
            answer = Grader(llm_client=client, default_tier="llm").grade(request)
            result["response"] = answer.model_dump(exclude={"submission_id"})
        except Exception as exc:  # a failed submission is a result too
            result["error"] = f"{type(exc).__name__}: {exc}"
        result["calls"] = len(usage)
        result["cost_usd"] = round(
            sum(
                item.input_tokens * PRICE["input"]
                + (item.cache_read_input_tokens or 0) * PRICE["cached"]
                + item.output_tokens * PRICE["output"]
                for item in usage
            )
            / 1e6,
            7,
        )
        return result

    jobs = [(repeat, row) for repeat in range(repeats) for row in rows]
    with ThreadPoolExecutor(24) as pool:
        results = list(pool.map(grade, jobs))
    saved = {
        "model": ClaudeGraderClient().model,
        "measured_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "repeats": repeats,
        "results": results,
    }
    LIVE_RESULTS.write_text(json.dumps(saved, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def saved_live_report(rubrics: dict[str, Any], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """The report for the live tier, computed from the answers saved in live.json."""
    saved = json.loads(LIVE_RESULTS.read_text(encoding="utf-8"))
    by_id = {row["submission_id"]: row for row in rows}
    observations: list[Observation] = []
    pipeline: list[SubmissionRun] = []
    seen: dict[tuple[str, str], set[int]] = {}
    results = [item for item in saved["results"] if item["submission_id"] in by_id]
    for item in results:
        row = by_id[item["submission_id"]]
        answer = item.get("response")
        if answer is None:
            pipeline.append(SubmissionRun(row["submission_id"], 0, "error", 0, 0, 0, item["error"]))
            continue
        scores = {score["criterion_id"]: score for score in answer["criteria"]}
        for index, criterion in enumerate(rubrics[row["assignment"]]["criteria"]):
            predicted = int(round(scores[criterion["id"]]["points"]))
            seen.setdefault((row["submission_id"], criterion["id"]), set()).add(predicted)
            observations.append(
                Observation(
                    row["submission_id"], criterion["id"], criterion["name"], row["assignment"],
                    int(row["human"][index]), predicted, int(round(criterion["max_points"])),
                )
            )
        pipeline.append(
            SubmissionRun(
                row["submission_id"], answer["latency_ms"], "llm", int(item["calls"] > 1),
                answer["invalid_spans"], sum(len(s["cited_spans"]) for s in answer["criteria"]),
            )
        )
    report = build_tier_report("llm", rubrics, observations, pipeline)
    report["description"] = (
        f"Live {saved['model']}, {saved['repeats']} runs, measured {saved['measured_at'][:10]}."
    )
    report["cost_usd_per_1000_submissions"] = round(
        1000 * statistics.mean(item["cost_usd"] for item in results), 3
    )
    report["scores_that_changed_between_runs"] = sum(len(values) > 1 for values in seen.values())
    return report


def pipeline_stats(pipeline: list[SubmissionRun]) -> dict[str, Any]:
    if not pipeline:
        return {
            "runs": 0,
            "p50_latency_ms": 0,
            "p95_latency_ms": 0,
            "parse_failure_rate": 0.0,
            "invalid_span_rate": 0.0,
            "fallback_rate": 0.0,
            "errors": 0,
            "total_invalid_spans": 0,
            "total_valid_spans": 0,
        }
    latencies = [item.latency_ms for item in pipeline]
    errors = sum(1 for item in pipeline if item.error)
    parse_failures = sum(1 for item in pipeline if item.parse_failures > 0)
    invalid = sum(item.invalid_spans for item in pipeline)
    valid = sum(item.valid_spans for item in pipeline)
    fallback = sum(1 for item in pipeline if item.tier_used == "fallback")
    return {
        "runs": len(pipeline),
        "p50_latency_ms": int(round(float(np.percentile(latencies, 50)))),
        "p95_latency_ms": int(round(float(np.percentile(latencies, 95)))),
        "parse_failure_rate": round(parse_failures / len(pipeline), 4),
        "invalid_span_rate": round(invalid / (invalid + valid), 4) if invalid + valid else 0.0,
        "fallback_rate": round(fallback / len(pipeline), 4),
        "errors": errors,
        "total_invalid_spans": invalid,
        "total_valid_spans": valid,
    }


def build_tier_report(
    tier: str,
    rubrics: dict[str, Any],
    observations: list[Observation],
    pipeline: list[SubmissionRun],
) -> dict[str, Any]:
    per_criterion: dict[str, Any] = {}
    for key, assignment in rubrics.items():
        for criterion in assignment["criteria"]:
            subset = [
                item for item in observations if item.criterion_id == criterion["id"]
            ]
            per_criterion[criterion["id"]] = {
                "name": criterion["name"],
                "assignment": key,
                "max_points": int(round(criterion["max_points"])),
                **agreement_metrics(subset, int(round(criterion["max_points"]))),
            }

    overall = agreement_metrics(observations, 4)
    return {
        "tier": tier,
        "description": TIER_DESCRIPTIONS[tier],
        "synthetic": tier == "mock",
        "overall": overall,
        "per_criterion": per_criterion,
        "pipeline": pipeline_stats(pipeline),
    }


def threshold_entries(
    tier_report: dict[str, Any], thresholds: dict[str, Any]
) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []

    def add(scope: str, metrics: dict[str, Any], limits: dict[str, Any]) -> None:
        checks = [
            ("adjacent_agreement", "min_adjacent", "floor", 1.0),
            ("mae", "max_mae", "ceiling", 1.0),
            ("qwk", "min_qwk", "floor", 1.0),
        ]
        for metric, key, kind, scale in checks:
            if key not in limits or metric not in metrics:
                continue
            actual = float(metrics[metric])
            limit = float(limits[key])
            passed = actual >= limit if kind == "floor" else actual <= limit
            headroom = actual - limit if kind == "floor" else limit - actual
            entries.append(
                {
                    "scope": scope,
                    "metric": metric,
                    "actual": round(actual, 4),
                    "threshold": round(limit, 4),
                    "kind": kind,
                    "headroom": round(headroom, 4),
                    "passed": passed,
                    "actual_percent": round(actual * 100, 2) if metric != "mae" else None,
                    "threshold_percent": round(limit * 100, 2) if metric != "mae" else None,
                }
            )

    overall_limits = thresholds.get("overall", {})
    add("overall", tier_report["overall"], overall_limits)
    for criterion_id, limits in thresholds.get("criteria", {}).items():
        metrics = tier_report["per_criterion"].get(criterion_id)
        if metrics is None:
            continue
        add(metrics["name"], metrics, limits)
    return entries


def markdown(report: dict[str, Any]) -> str:
    lines: list[str] = []
    lines.append("# RubricMark eval report")
    lines.append("")
    lines.append(f"Generated: {report['generated_at']}")
    lines.append("")
    lines.append(
        f"Dataset: {report['dataset']['submissions']} submissions · "
        f"{report['dataset']['criteria']} criteria · "
        f"{report['dataset']['assignments']} assignments."
    )
    lines.append("")
    lines.append(
        "The live tier comes from the answers saved in `live.json`. "
        "`--live` calls the model again."
    )
    lines.append("")
    lines.append("## Overall")
    lines.append("")
    lines.append("| Tier | n | Exact | Adjacent ±1 | MAE | QWK | Source |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: | --- |")
    for tier, data in report["tiers"].items():
        if data.get("skipped"):
            lines.append(
                f"| {tier} | — | — | — | — | — | {data['reason']} |"
            )
            continue
        overall = data["overall"]
        lines.append(
            f"| {tier} | {overall['n']} | {overall['exact_agreement'] * 100:.2f}% | "
            f"{overall['adjacent_agreement'] * 100:.2f}% | {overall['mae']:.3f} | "
            f"{overall['qwk']:.3f} | {data['description']} |"
        )
    lines.append("")
    lines.append("## Per criterion")
    for tier, data in report["tiers"].items():
        if data.get("skipped"):
            continue
        lines.append("")
        lines.append(f"### {tier}")
        lines.append("")
        lines.append("| Criterion | n | Exact | Adjacent ±1 | MAE | QWK |")
        lines.append("| --- | ---: | ---: | ---: | ---: | ---: |")
        for criterion in data["per_criterion"].values():
            lines.append(
                f"| {criterion['name']} | {criterion['n']} | "
                f"{criterion['exact_agreement'] * 100:.2f}% | "
                f"{criterion['adjacent_agreement'] * 100:.2f}% | "
                f"{criterion['mae']:.3f} | {criterion['qwk']:.3f} |"
            )
    lines.append("")
    lines.append("## Pipeline statistics")
    lines.append("")
    lines.append("| Tier | p50 ms | p95 ms | Parse-failure rate | Invalid-span rate | Fallback rate | Errors |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for tier, data in report["tiers"].items():
        if data.get("skipped"):
            continue
        stats = data["pipeline"]
        lines.append(
            f"| {tier} | {stats['p50_latency_ms']} | {stats['p95_latency_ms']} | "
            f"{stats['parse_failure_rate'] * 100:.2f}% | "
            f"{stats['invalid_span_rate'] * 100:.2f}% | "
            f"{stats['fallback_rate'] * 100:.2f}% | {stats['errors']} |"
        )
    lines.append("")
    lines.append("## Threshold check")
    lines.append("")
    check = report.get("threshold_check")
    if not check:
        lines.append("No thresholds were evaluated.")
    else:
        lines.append(
            f"Tier `{check['tier']}`: **{'PASS' if check['passed'] else 'FAIL'}**."
        )
        lines.append("")
        lines.append("| Scope | Metric | Measured | Requirement | Headroom | Status |")
        lines.append("| --- | --- | ---: | ---: | ---: | --- |")
        for entry in check["entries"]:
            measured = (
                f"{entry['actual']:.3f}"
                if entry["metric"] == "mae"
                else f"{entry['actual'] * 100:.2f}%"
            )
            requirement = (
                f"≤ {entry['threshold']:.3f}"
                if entry["kind"] == "ceiling"
                else f"≥ {entry['threshold'] * 100:.2f}%"
            )
            headroom = (
                f"{entry['headroom']:.3f}"
                if entry["metric"] == "mae"
                else f"{entry['headroom'] * 100:.2f} pts"
            )
            lines.append(
                f"| {entry['scope']} | {entry['metric']} | {measured} | {requirement} | "
                f"{headroom} | {'PASS' if entry['passed'] else 'FAIL'} |"
            )
        if check["failures"]:
            lines.append("")
            for failure in check["failures"]:
                lines.append(f"- REGRESSION: {failure}")
    lines.append("")
    lines.append("## Provenance")
    lines.append("")
    lines.append(
        "Labels and their production method are documented in "
        "`grader/evals/data/README.md`. The mock tier replays synthetic fixtures "
        "built from those labels and is not live model output."
    )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="RubricMark eval harness")
    parser.add_argument(
        "--tiers",
        default="fallback,mock,llm",
        help="Comma-separated tiers to run (fallback,mock,llm)",
    )
    parser.add_argument("--check", action="store_true", help="Enforce thresholds")
    parser.add_argument("--live", action="store_true", help="Call the model, which costs money")
    parser.add_argument("--repeats", type=int, default=3, help="Runs per submission with --live")
    parser.add_argument("--check-tier", default="fallback")
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--thresholds", default=str(DEFAULT_THRESHOLDS))
    parser.add_argument("--fixtures", default=str(DEFAULT_FIXTURES))
    parser.add_argument("--output-dir", default=str(REPORT_DIR))
    args = parser.parse_args()

    rubrics, rows = load_dataset(args.limit)
    if args.live:
        run_live(rubrics, rows, args.repeats)
    tier_names = [tier.strip() for tier in args.tiers.split(",") if tier.strip()]
    requested = list(dict.fromkeys(["fallback", *tier_names]))

    report: dict[str, Any] = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": {
            "submissions": len(rows),
            "criteria": sum(len(item["criteria"]) for item in rubrics.values()),
            "assignments": len(rubrics),
            "tags": {
                tag: sum(1 for row in rows if tag in row["tags"])
                for tag in ("strong", "mid", "weak", "off_topic", "too_short", "empty", "adversarial")
            },
        },
        "tiers": {},
    }

    for tier in requested:
        if tier == "llm":
            report["tiers"][tier] = saved_live_report(rubrics, rows)
            continue
        observations, pipeline, note = run_tier(
            tier, rubrics, rows, Path(args.fixtures)
        )
        if note:
            report["tiers"][tier] = {"skipped": True, "reason": note}
            continue
        report["tiers"][tier] = build_tier_report(
            tier, rubrics, observations, pipeline
        )

    thresholds_path = Path(args.thresholds)
    thresholds: dict[str, Any] = {}
    threshold_check: dict[str, Any] | None = None
    if thresholds_path.exists():
        thresholds = json.loads(thresholds_path.read_text(encoding="utf-8"))
        check_tier = thresholds.get("tier", args.check_tier)
        tier_report = report["tiers"].get(check_tier)
        if tier_report and not tier_report.get("skipped"):
            entries = threshold_entries(tier_report, thresholds)
            failures = []
            for entry in entries:
                if entry["passed"]:
                    continue
                if entry["kind"] == "floor":
                    failures.append(
                        f"{entry['scope']} {entry['metric']} {entry['actual'] * 100:.2f}% "
                        f"< floor {entry['threshold'] * 100:.2f}% "
                        f"({(entry['actual'] - entry['threshold']) * 100:+.2f} pts)"
                    )
                else:
                    failures.append(
                        f"{entry['scope']} {entry['metric']} {entry['actual']:.3f} "
                        f"> ceiling {entry['threshold']:.3f} "
                        f"({entry['actual'] - entry['threshold']:+.3f})"
                    )
            threshold_check = {
                "tier": check_tier,
                "passed": len(failures) == 0,
                "entries": entries,
                "failures": failures,
            }
    report["thresholds"] = thresholds
    report["threshold_check"] = threshold_check

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "latest.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )
    (output_dir / "latest.md").write_text(markdown(report), encoding="utf-8")

    print(markdown(report))
    print(f"Wrote {output_dir / 'latest.json'}")
    print(f"Wrote {output_dir / 'latest.md'}")

    if args.check:
        if threshold_check is None:
            print("No threshold check was possible.", file=sys.stderr)
            return 2
        if not threshold_check["passed"]:
            for failure in threshold_check["failures"]:
                print(f"REGRESSION: {failure}", file=sys.stderr)
            return 1
        print(
            f"Threshold gate passed for tier {threshold_check['tier']} "
            f"({len(threshold_check['entries'])} checks)."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
