from __future__ import annotations

import json

import pytest

from app.clients.base import GraderClient, GraderUnavailable, GradeParseError
from app.clients.fallback import FallbackGraderClient
from app.clients.mock import MockGraderClient
from app.grading import Grader, verify_cited_spans
from app.schemas import CitedSpan, CriterionGrade, GradeRequest

from tests.conftest import criterion, make_request


class StubClient(GraderClient):
    name = "stub"
    model_version = "stub-v1"

    def __init__(self, grades: list[CriterionGrade] | None = None, error: Exception | None = None):
        self.grades = grades or []
        self.error = error

    def grade(self, request: GradeRequest, prompt: str) -> list[CriterionGrade]:
        del request, prompt
        if self.error:
            raise self.error
        return self.grades


def grades_for(request: GradeRequest, points: float = 3, quote: str = "four-day school week should be adopted") -> list[CriterionGrade]:
    return [
        CriterionGrade(
            criterion_id=criterion_item.id,
            points=points,
            rationale="Looks solid.",
            cited_spans=[CitedSpan(start=0, end=0, quote=quote)],
            confidence=0.9,
        )
        for criterion_item in request.rubric
    ]


def test_hallucinated_quote_is_dropped() -> None:
    text = "The school week should change. This is the real sentence."
    spans = [
        CitedSpan(start=0, end=0, quote="This quote never appears anywhere."),
        CitedSpan(start=0, end=0, quote="This is the real sentence."),
    ]
    verified, invalid = verify_cited_spans(text, spans)
    assert invalid == 1
    assert [span.quote for span in verified] == ["This is the real sentence."]


def test_wrong_offsets_are_repaired() -> None:
    text = "Students need rest. A shorter week can help."
    spans = [CitedSpan(start=999, end=1001, quote="Students need rest.")]
    verified, invalid = verify_cited_spans(text, spans)
    assert invalid == 0
    assert verified[0].start == 0
    assert text[verified[0].start : verified[0].end] == verified[0].quote


def test_whitespace_difference_is_repaired_to_exact_text() -> None:
    text = "Students\nneed   rest. A shorter week can help."
    spans = [CitedSpan(start=0, end=0, quote="Students need rest.")]
    verified, invalid = verify_cited_spans(text, spans)
    assert invalid == 0
    assert text[verified[0].start : verified[0].end] == verified[0].quote


def test_pipeline_drops_invalid_spans_and_counts_them() -> None:
    request = make_request()
    stub = StubClient(grades_for(request, quote="not in the submission at all"))
    response = Grader(llm_client=stub, default_tier="llm").grade(request)
    assert response.invalid_spans == len(request.rubric)
    assert all(item.cited_spans == [] for item in response.criteria)


def test_points_are_clamped_to_the_rubric_maximum() -> None:
    request = make_request()
    high = StubClient(grades_for(request, points=99))
    response = Grader(llm_client=high, default_tier="llm").grade(request)
    assert [item.points for item in response.criteria] == [4, 4]
    assert response.total_points == 8

    low = StubClient(grades_for(request, points=-12))
    response = Grader(llm_client=low, default_tier="llm").grade(request)
    assert [item.points for item in response.criteria] == [0, 0]


def test_auto_falls_back_when_client_raises() -> None:
    request = make_request(tier="auto")
    failing = StubClient(error=GraderUnavailable("simulated outage"))
    response = Grader(llm_client=failing, default_tier="auto").grade(request)
    assert response.tier_used == "fallback"
    assert response.model_version == "fallback-rubric-v1"
    assert response.parse_failures == 0
    assert len(response.criteria) == len(request.rubric)


def test_auto_records_parse_failure_when_json_breaks() -> None:
    request = make_request(tier="auto")
    failing = StubClient(error=GradeParseError("bad json"))
    response = Grader(llm_client=failing, default_tier="auto").grade(request)
    assert response.tier_used == "fallback"
    assert response.parse_failures == 1


def test_llm_tier_fails_loudly_without_a_client() -> None:
    request = make_request(tier="llm")
    with pytest.raises(GraderUnavailable):
        Grader(llm_client=None, default_tier="llm").grade(request)


def test_fallback_is_deterministic_through_the_pipeline() -> None:
    request = make_request(tier="fallback")
    grader = Grader(default_tier="fallback")
    first = grader.grade(request).model_dump()
    second = grader.grade(request).model_dump()
    first.pop("latency_ms")
    second.pop("latency_ms")
    assert json.dumps(first, sort_keys=True) == json.dumps(second, sort_keys=True)


def test_mock_tier_replays_fixtures_by_submission_id() -> None:
    request = make_request(tier="mock")
    fixtures = {
        request.submission_id or "": {
            "criteria": [
                {
                    "criterion_id": item.id,
                    "points": 2,
                    "rationale": "replayed",
                    "cited_spans": [{"quote": "four-day school week should be adopted"}],
                    "confidence": 0.7,
                }
                for item in request.rubric
            ]
        }
    }
    response = Grader(
        mock_client=MockGraderClient(fixtures), default_tier="mock"
    ).grade(request)
    assert response.tier_used == "mock"
    assert response.model_version == "mock-replay-v1"
    assert [item.points for item in response.criteria] == [2, 2]
    assert all(item.cited_spans for item in response.criteria)


def test_missing_mock_fixture_raises() -> None:
    request = make_request(tier="mock", submission_id="missing")
    with pytest.raises(GraderUnavailable):
        Grader(mock_client=MockGraderClient({}), default_tier="mock").grade(request)


def test_response_contains_every_criterion_in_rubric_order() -> None:
    request = make_request(
        criteria=[criterion("a", "Thesis & Position"), criterion("b", "Evidence & Support")]
    )
    response = Grader(default_tier="fallback").grade(request)
    assert [item.criterion_id for item in response.criteria] == ["a", "b"]
    assert response.tier_used == "fallback"
    assert response.prompt_version == "v1"
    assert response.max_points == 8


def test_fallback_client_does_not_call_a_model() -> None:
    request = make_request()
    client = FallbackGraderClient()
    # Passing a prompt that is obviously not JSON must not matter.
    grades = client.grade(request, "THIS IS NOT A PROMPT")
    assert len(grades) == len(request.rubric)


def test_straight_quotes_match_curly_ones_in_the_text() -> None:
    text = "Opening line. The city\u2019s plan is \u201cbold\u201d and it works."
    verified, invalid = verify_cited_spans(
        text, [CitedSpan(start=0, end=0, quote="The city's plan is \"bold\"")]
    )
    assert invalid == 0
    assert verified[0].quote == "The city\u2019s plan is \u201cbold\u201d"
    assert text[verified[0].start : verified[0].end] == verified[0].quote
