"""Request/response contracts for the grading service."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class RubricLevel(BaseModel):
    level: int = 0
    points: float = 0.0
    label: str = ""
    descriptor: str = ""


class RubricCriterion(BaseModel):
    id: str
    name: str
    description: str = ""
    max_points: float = Field(gt=0)
    level_descriptors: list[RubricLevel] = Field(default_factory=list)


class GradeRequest(BaseModel):
    submission_id: str | None = None
    submission_text: str
    rubric: list[RubricCriterion] = Field(min_length=1, max_length=20)
    prompt_version: str = "v1"
    tier: Literal["auto", "llm", "fallback", "mock"] = "auto"
    min_words: int = 0
    assignment_title: str | None = None


class CitedSpan(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    quote: str


class CriterionGrade(BaseModel):
    criterion_id: str
    points: float
    rationale: str
    cited_spans: list[CitedSpan] = Field(default_factory=list)
    confidence: float = 0.5


class GradeResponse(BaseModel):
    submission_id: str | None = None
    criteria: list[CriterionGrade]
    total_points: float
    max_points: float
    tier_used: Literal["llm", "fallback", "mock"]
    model_version: str
    prompt_version: str
    latency_ms: int
    parse_failures: int = 0
    invalid_spans: int = 0


class BatchGradeRequest(BaseModel):
    submissions: list[GradeRequest] = Field(min_length=1, max_length=200)


class BatchGradeItem(BaseModel):
    submission_id: str | None = None
    ok: bool
    result: GradeResponse | None = None
    error: str | None = None


class BatchGradeResponse(BaseModel):
    results: list[BatchGradeItem]
