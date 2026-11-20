from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app

from tests.conftest import TEXT

client = TestClient(app)


def _rubric() -> list[dict[str, object]]:
    return [
        {
            "id": "c1",
            "name": "Thesis & Position",
            "description": "States a clear position.",
            "max_points": 4,
            "level_descriptors": [
                {"level": 0, "points": 0, "label": "None", "descriptor": "No position."},
                {"level": 2, "points": 2, "label": "Developing", "descriptor": "Broad claim."},
                {"level": 4, "points": 4, "label": "Exemplary", "descriptor": "Nuanced thesis."},
            ],
        },
        {
            "id": "c2",
            "name": "Evidence & Support",
            "description": "Uses specific evidence.",
            "max_points": 4,
            "level_descriptors": [
                {"level": 0, "points": 0, "label": "None", "descriptor": "No evidence."},
                {"level": 4, "points": 4, "label": "Exemplary", "descriptor": "Strong data."},
            ],
        },
    ]


def _payload(tier: str = "fallback", submission_id: str = "api-sub-1") -> dict[str, object]:
    return {
        "submission_id": submission_id,
        "submission_text": TEXT,
        "rubric": _rubric(),
        "prompt_version": "v1",
        "tier": tier,
        "min_words": 150,
        "assignment_title": "The Case for a Four-Day School Week",
    }


def test_health() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["ok"] is True


def test_grade_fallback_returns_cited_spans(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GRADER_TIER", raising=False)
    response = client.post("/grade", json=_payload("fallback"))
    assert response.status_code == 200
    body = response.json()
    assert body["tier_used"] == "fallback"
    assert body["prompt_version"] == "v1"
    assert body["model_version"] == "fallback-rubric-v1"
    assert len(body["criteria"]) == 2
    for criterion in body["criteria"]:
        for span in criterion["cited_spans"]:
            assert TEXT[span["start"] : span["end"]] == span["quote"]


def test_grade_llm_without_key_is_503(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GRADER_TIER", raising=False)
    response = client.post("/grade", json=_payload("llm"))
    assert response.status_code == 503


def test_fail_rate_injection_returns_503(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRADER_FAIL_RATE", "1.0")
    response = client.post("/grade", json=_payload("fallback"))
    assert response.status_code == 503
    assert "Injected" in response.json()["detail"]


def test_batch_endpoint_grades_every_submission(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRADER_FAIL_RATE", "0")
    monkeypatch.delenv("GRADER_TIER", raising=False)
    body = {
        "submissions": [
            _payload("fallback", "batch-1"),
            _payload("fallback", "batch-2"),
        ]
    }
    response = client.post("/grade/batch", json=body)
    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 2
    assert all(item["ok"] for item in results)
    assert results[0]["result"]["submission_id"] == "batch-1"


def test_batch_captures_per_item_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRADER_FAIL_RATE", "1.0")
    body = {"submissions": [_payload("fallback", "batch-x")]}
    response = client.post("/grade/batch", json=body)
    assert response.status_code == 200
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert "Injected" in result["error"]


def test_empty_rubric_is_rejected() -> None:
    payload = _payload()
    payload["rubric"] = []
    response = client.post("/grade", json=payload)
    assert response.status_code == 422
