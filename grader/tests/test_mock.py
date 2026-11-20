from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.clients.base import GraderUnavailable
from app.clients.mock import MockGraderClient

from tests.conftest import make_request


def test_mock_client_loads_fixture_file(tmp_path: Path) -> None:
    request = make_request(tier="mock", submission_id="sub-42")
    fixture = {
        "sub-42": {
            "criteria": [
                {
                    "criterion_id": criterion.id,
                    "points": 3,
                    "rationale": "Synthetic replay.",
                    "cited_spans": ["A four-day school week should be adopted"],
                    "confidence": 0.8,
                }
                for criterion in request.rubric
            ]
        }
    }
    path = tmp_path / "fixtures.json"
    path.write_text(json.dumps(fixture), encoding="utf-8")
    client = MockGraderClient.from_path(path)
    grades = client.grade(request, "")
    assert [grade.points for grade in grades] == [3, 3]
    assert client.model_version == "mock-replay-v1"


def test_mock_client_missing_fixture_raises() -> None:
    request = make_request(tier="mock", submission_id="absent")
    with pytest.raises(GraderUnavailable):
        MockGraderClient({}).grade(request, "")


def test_mock_client_requires_submission_id() -> None:
    request = make_request(tier="mock", submission_id=None)
    with pytest.raises(GraderUnavailable):
        MockGraderClient({}).grade(request, "")


def test_mock_client_rejects_incomplete_fixture() -> None:
    request = make_request(tier="mock", submission_id="sub-1")
    fixture = {
        "sub-1": {
            "criteria": [
                {
                    "criterion_id": request.rubric[0].id,
                    "points": 2,
                    "rationale": "",
                    "cited_spans": [],
                    "confidence": 0.5,
                }
            ]
        }
    }
    with pytest.raises(GraderUnavailable):
        MockGraderClient(fixture).grade(request, "")
