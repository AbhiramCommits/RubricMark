"""Tier selection, span verification, and grade finalisation."""

from __future__ import annotations

import math
import os
import re
import time
from pathlib import Path

from app.clients.base import GraderClient, GraderUnavailable, GradeParseError
from app.clients.claude import ClaudeGraderClient
from app.clients.fallback import FallbackGraderClient
from app.clients.mock import MockGraderClient
from app.prompts.v1 import get_prompt_builder
from app.schemas import CitedSpan, CriterionGrade, GradeRequest, GradeResponse, RubricCriterion

_WHITESPACE_RE = re.compile(r"\s+")
# One character for one character, so offsets stay valid.
_PLAIN_QUOTES = str.maketrans("\u2018\u2019\u201c\u201d", "''\"\"")


def verify_cited_spans(text: str, spans: list[CitedSpan]) -> tuple[list[CitedSpan], int]:
    """Keep only quotes that literally appear in the submission.

    Repairs wrong offsets, whitespace and curly/straight quote marks IFF the quote
    can be located in the text. Anything else is dropped and counted as an invalid span.
    """
    verified: list[CitedSpan] = []
    invalid = 0
    seen: set[tuple[int, int]] = set()

    for span in spans:
        quote = span.quote
        if not quote.strip():
            invalid += 1
            continue

        start = -1
        if 0 <= span.start < len(text) and text.startswith(quote, span.start):
            start = span.start
        else:
            found = text.find(quote)
            if found >= 0:
                start = found
            else:
                parts = [re.escape(part) for part in _WHITESPACE_RE.split(quote.strip()) if part]
                if parts:
                    match = re.search(
                        r"\s+".join(part.translate(_PLAIN_QUOTES) for part in parts),
                        text.translate(_PLAIN_QUOTES),
                    )
                    if match:
                        start = match.start()
                        quote = text[match.start() : match.end()]

        if start < 0:
            invalid += 1
            continue

        end = start + len(quote)
        if end > len(text) or text[start:end] != quote:
            invalid += 1
            continue
        if (start, end) in seen:
            continue
        seen.add((start, end))
        verified.append(CitedSpan(start=start, end=end, quote=quote))
        if len(verified) >= 3:
            break

    return verified, invalid


def _clamp_points(points: float, maximum: float) -> float:
    if not isinstance(points, (int, float)) or not math.isfinite(float(points)):
        return 0.0
    return round(max(0.0, min(float(maximum), float(points))), 2)


class Grader:
    def __init__(
        self,
        *,
        llm_client: GraderClient | None = None,
        fallback_client: GraderClient | None = None,
        mock_client: GraderClient | None = None,
        default_tier: str = "auto",
        prompt_version: str = "v1",
    ) -> None:
        self.llm_client = llm_client
        self.fallback_client = fallback_client or FallbackGraderClient()
        self.mock_client = mock_client or MockGraderClient({})
        self.default_tier = default_tier
        self.prompt_version = prompt_version

    def _effective_tier(self, request: GradeRequest) -> str:
        if self.default_tier in ("llm", "fallback", "mock"):
            return self.default_tier
        return request.tier

    def grade(self, request: GradeRequest) -> GradeResponse:
        started = time.perf_counter()
        tier = self._effective_tier(request)
        prompt_version = request.prompt_version or self.prompt_version
        parse_failures = 0
        tier_used: str
        model_version: str
        raw: list[CriterionGrade]

        if tier == "auto":
            try:
                raw, model_version = self._run_llm(request, prompt_version)
                tier_used = "llm"
            except GraderUnavailable as exc:
                parse_failures = 1 if isinstance(exc, GradeParseError) else 0
                raw = self.fallback_client.grade(request, "")
                tier_used = "fallback"
                model_version = self.fallback_client.model_version
        elif tier == "llm":
            raw, model_version = self._run_llm(request, prompt_version)
            tier_used = "llm"
        elif tier == "mock":
            if self.mock_client is None:
                raise GraderUnavailable("Mock tier requested but no mock client is configured")
            raw = self.mock_client.grade(request, "")
            tier_used = "mock"
            model_version = self.mock_client.model_version
        else:
            raw = self.fallback_client.grade(request, "")
            tier_used = "fallback"
            model_version = self.fallback_client.model_version

        elapsed_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return self._finalize(
            request=request,
            raw=raw,
            tier_used=tier_used,
            model_version=model_version,
            prompt_version=prompt_version,
            latency_ms=elapsed_ms,
            parse_failures=parse_failures,
        )

    def _run_llm(
        self, request: GradeRequest, prompt_version: str
    ) -> tuple[list[CriterionGrade], str]:
        if self.llm_client is None:
            raise GraderUnavailable("No Claude client is configured")
        builder = get_prompt_builder(prompt_version)
        prompt = builder(request)
        grades = self.llm_client.grade(request, prompt)
        return grades, self.llm_client.model_version

    def _finalize(
        self,
        *,
        request: GradeRequest,
        raw: list[CriterionGrade],
        tier_used: str,
        model_version: str,
        prompt_version: str,
        latency_ms: int,
        parse_failures: int,
    ) -> GradeResponse:
        by_id = {grade.criterion_id: grade for grade in raw}
        verified_grades: list[CriterionGrade] = []
        total_invalid = 0
        total_points = 0.0
        max_points = 0.0

        for criterion in request.rubric:
            grade = by_id.get(criterion.id)
            if grade is None:
                verified_grades.append(
                    CriterionGrade(
                        criterion_id=criterion.id,
                        points=0.0,
                        rationale="No score was returned for this criterion.",
                        cited_spans=[],
                        confidence=0.0,
                    )
                )
                max_points += criterion.max_points
                continue

            spans, invalid = verify_cited_spans(request.submission_text, grade.cited_spans)
            total_invalid += invalid
            points = _clamp_points(grade.points, criterion.max_points)
            total_points += points
            max_points += criterion.max_points

            verified_grades.append(
                CriterionGrade(
                    criterion_id=criterion.id,
                    points=points,
                    rationale=grade.rationale or "No rationale was returned.",
                    cited_spans=spans,
                    confidence=max(0.0, min(1.0, grade.confidence)),
                )
            )

        return GradeResponse(
            submission_id=request.submission_id,
            criteria=verified_grades,
            total_points=round(total_points, 2),
            max_points=round(max_points, 2),
            tier_used=tier_used,  # type: ignore[arg-type]
            model_version=model_version,
            prompt_version=prompt_version,
            latency_ms=latency_ms,
            parse_failures=parse_failures,
            invalid_spans=total_invalid,
        )


def build_default_grader() -> Grader:
    fixtures = os.environ.get("GRADER_MOCK_FIXTURES")
    fixture_path = (
        Path(fixtures)
        if fixtures
        else Path(__file__).resolve().parent.parent / "evals" / "fixtures" / "replay.json"
    )
    return Grader(
        llm_client=ClaudeGraderClient(),
        fallback_client=FallbackGraderClient(),
        mock_client=MockGraderClient.from_path(fixture_path),
        default_tier=os.environ.get("GRADER_TIER", "auto"),
        prompt_version=os.environ.get("PROMPT_VERSION", "v1"),
    )


def grade_submission(
    request: GradeRequest, grader: Grader | None = None
) -> GradeResponse:
    """Grade one submission. This is the function the HTTP layer calls."""
    return (grader or build_default_grader()).grade(request)


def rubric_max_points(rubric: list[RubricCriterion]) -> float:
    return round(sum(criterion.max_points for criterion in rubric), 2)
