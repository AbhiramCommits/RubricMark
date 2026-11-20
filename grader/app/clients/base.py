"""Client protocol shared by the Claude, fallback, and replay implementations."""

from __future__ import annotations

from typing import Protocol

from app.schemas import CriterionGrade, GradeRequest


class GraderUnavailable(RuntimeError):
    """The model could not produce a usable grade after retries."""


class GradeParseError(GraderUnavailable):
    """The model responded, but not with parseable, valid grade JSON."""


class GraderClient(Protocol):
    name: str
    model_version: str

    def grade(self, request: GradeRequest, prompt: str) -> list[CriterionGrade]:
        ...
