from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from app.clients.base import GraderUnavailable, GradeParseError
from app.clients.claude import ClaudeGraderClient, parse_response

from tests.conftest import make_request


def _payload(request):
    return {
        "criteria": [
            {
                "criterion_id": criterion.id,
                "points": 3,
                "rationale": "Clear thesis.",
                "cited_spans": [{"quote": "A four-day school week should be adopted"}],
                "confidence": 0.88,
            }
            for criterion in request.rubric
        ]
    }


def _message(payload):
    return SimpleNamespace(
        content=[SimpleNamespace(text="```json\n" + json.dumps(payload) + "\n```")]
    )


class FakeMessages:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


class FakeAnthropic:
    def __init__(self, outcomes):
        self.messages = FakeMessages(outcomes)


def _client(outcomes, sleeps):
    return ClaudeGraderClient(
        client=FakeAnthropic(outcomes),
        api_key="test-key",
        model="test-model",
        max_retries=3,
        sleep=sleeps.append,
        random_fn=lambda: 0.0,
    )


def test_retries_then_succeeds() -> None:
    request = make_request(tier="llm")
    sleeps: list[float] = []
    client = _client([RuntimeError("temporary"), _message(_payload(request))], sleeps)
    grades = client.grade(request, "prompt")
    assert len(grades) == len(request.rubric)
    assert len(client._client.messages.calls) == 2
    assert len(sleeps) == 1


def test_retry_backoff_increases_and_then_raises() -> None:
    request = make_request(tier="llm")
    sleeps: list[float] = []
    client = _client(
        [RuntimeError("one"), RuntimeError("two"), RuntimeError("three")], sleeps
    )
    with pytest.raises(GraderUnavailable):
        client.grade(request, "prompt")
    assert len(client._client.messages.calls) == 3
    assert len(sleeps) == 2
    assert 0.49 <= sleeps[0] <= 0.51
    assert 0.99 <= sleeps[1] <= 1.01


def test_json_parse_failure_is_retried() -> None:
    request = make_request(tier="llm")
    sleeps: list[float] = []
    client = _client(["this is not json", _message(_payload(request))], sleeps)
    grades = client.grade(request, "prompt")
    assert len(grades) == len(request.rubric)
    assert len(sleeps) == 1


def test_exhausted_parse_failures_raise_parse_error() -> None:
    request = make_request(tier="llm")
    sleeps: list[float] = []
    client = _client(["nope", "still nope", "nope again"], sleeps)
    with pytest.raises(GradeParseError):
        client.grade(request, "prompt")


def test_missing_api_key_raises_without_network() -> None:
    request = make_request(tier="llm")
    client = ClaudeGraderClient(api_key="", sleep=lambda _: None)
    with pytest.raises(GraderUnavailable):
        client.grade(request, "prompt")


def test_parse_response_rejects_missing_criteria() -> None:
    request = make_request()
    payload = _payload(request)
    payload["criteria"].pop()
    with pytest.raises(GradeParseError):
        parse_response(json.dumps(payload), request)


def test_parse_response_rejects_unknown_criteria() -> None:
    request = make_request()
    payload = _payload(request)
    payload["criteria"][0]["criterion_id"] = "not-a-criterion"
    with pytest.raises(GradeParseError):
        parse_response(json.dumps(payload), request)


def test_parse_response_accepts_string_spans() -> None:
    request = make_request()
    payload = _payload(request)
    payload["criteria"][0]["cited_spans"] = ["A four-day school week should be adopted"]
    grades = parse_response(json.dumps(payload), request)
    assert grades[0].cited_spans[0].quote.startswith("A four-day")


def test_request_includes_timeout_and_zero_temperature() -> None:
    request = make_request(tier="llm")
    sleeps: list[float] = []
    client = _client([_message(_payload(request))], sleeps)
    client.grade(request, "prompt")
    call = client._client.messages.calls[0]
    assert call["temperature"] == 0
    assert call["timeout"] == client.timeout_seconds
    assert call["model"] == "test-model"
