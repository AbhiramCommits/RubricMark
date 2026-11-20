from __future__ import annotations

import pytest

from app.prompts.v1 import PROMPT_VERSION, build_prompt, get_prompt_builder

from tests.conftest import make_request


def test_prompt_contains_every_criterion_and_the_submission() -> None:
    request = make_request()
    prompt = build_prompt(request)
    for criterion in request.rubric:
        assert criterion.id in prompt
        assert criterion.name in prompt
    assert request.submission_text in prompt
    assert "verbatim" in prompt.lower()
    assert PROMPT_VERSION == "v1"


def test_prompt_is_deterministic() -> None:
    request = make_request()
    assert build_prompt(request) == build_prompt(request)


def test_prompt_renders_levels() -> None:
    prompt = build_prompt(make_request())
    assert "Exemplary" in prompt
    assert "maximum points: 4" in prompt


def test_unknown_prompt_version_is_rejected() -> None:
    with pytest.raises(ValueError):
        get_prompt_builder("v99")
