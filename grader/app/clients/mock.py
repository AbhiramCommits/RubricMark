"""Replay client: returns fixtures keyed by submission id.

Used by the eval harness's mock tier and by tests. Fixtures are clearly labelled
synthetic replays in the reports; they are never presented as live model output.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.clients.base import GraderUnavailable
from app.schemas import CitedSpan, CriterionGrade, GradeRequest


def _spans(value: Any) -> list[CitedSpan]:
    spans: list[CitedSpan] = []
    if not isinstance(value, list):
        return spans
    for item in value:
        if isinstance(item, str):
            if item.strip():
                spans.append(CitedSpan(start=0, end=0, quote=item))
        elif isinstance(item, dict):
            quote = item.get("quote")
            if isinstance(quote, str) and quote.strip():
                start = item.get("start", 0)
                end = item.get("end", 0)
                spans.append(
                    CitedSpan(
                        start=int(start) if isinstance(start, (int, float)) else 0,
                        end=int(end) if isinstance(end, (int, float)) else 0,
                        quote=quote,
                    )
                )
    return spans


class MockGraderClient:
    name = "mock"
    model_version = "mock-replay-v1"

    def __init__(self, fixtures: dict[str, Any] | None = None) -> None:
        self.fixtures = fixtures or {}

    @classmethod
    def from_path(cls, path: str | Path) -> "MockGraderClient":
        fixture_path = Path(path)
        if not fixture_path.exists():
            return cls({})
        with fixture_path.open("r", encoding="utf-8") as handle:
            payload = json.load(handle)
        if not isinstance(payload, dict):
            raise ValueError(f"Mock fixture {fixture_path} must be a JSON object")
        return cls(payload)

    def grade(self, request: GradeRequest, prompt: str) -> list[CriterionGrade]:
        del prompt
        if not request.submission_id:
            raise GraderUnavailable("Mock tier requires a submission_id")
        record = self.fixtures.get(request.submission_id)
        if record is None:
            raise GraderUnavailable(
                f"No replay fixture for submission {request.submission_id}"
            )

        entries = record.get("criteria") if isinstance(record, dict) else record
        if not isinstance(entries, list):
            raise GraderUnavailable(
                f"Fixture for {request.submission_id} has no criteria list"
            )

        by_id: dict[str, CriterionGrade] = {}
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            criterion_id = entry.get("criterion_id")
            if not isinstance(criterion_id, str):
                continue
            by_id[criterion_id] = CriterionGrade(
                criterion_id=criterion_id,
                points=float(entry.get("points", 0)),
                rationale=str(entry.get("rationale", "")),
                cited_spans=_spans(entry.get("cited_spans")),
                confidence=float(entry.get("confidence", 0.8)),
            )

        missing = [criterion.id for criterion in request.rubric if criterion.id not in by_id]
        if missing:
            raise GraderUnavailable(
                f"Fixture for {request.submission_id} is missing criteria {missing}"
            )
        return [by_id[criterion.id] for criterion in request.rubric]
