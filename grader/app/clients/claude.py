"""Live model client, through the official Anthropic Python SDK.

Set ANTHROPIC_BASE_URL to use another service with the same API, such as DeepSeek.
"""

from __future__ import annotations

import json
import os
import random
import re
import time
from typing import Any, Callable

import anthropic

from app.clients.base import GraderUnavailable, GradeParseError
from app.prompts.v1 import SYSTEM_PROMPT
from app.schemas import CitedSpan, CriterionGrade, GradeRequest

DEFAULT_MODEL = "claude-sonnet-4-5-20250929"
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def _extract_text(message: Any) -> str:
    pieces: list[str] = []
    for block in getattr(message, "content", []) or []:
        text = getattr(block, "text", None)
        if isinstance(text, str):
            pieces.append(text)
    return "\n".join(pieces).strip()


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = _FENCE_RE.sub("", text.strip())
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise GradeParseError("No JSON object found in model response")
    try:
        payload = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise GradeParseError(f"Model JSON did not parse: {exc}") from exc
    if not isinstance(payload, dict):
        raise GradeParseError("Model JSON root was not an object")
    return payload


def _coerce_spans(value: Any) -> list[CitedSpan]:
    spans: list[CitedSpan] = []
    if not isinstance(value, list):
        return spans
    for item in value:
        if isinstance(item, str):
            quote = item.strip()
            if quote:
                spans.append(CitedSpan(start=0, end=0, quote=quote))
        elif isinstance(item, dict):
            quote = item.get("quote")
            if not isinstance(quote, str) or not quote.strip():
                continue
            start = item.get("start", 0)
            end = item.get("end", 0)
            spans.append(
                CitedSpan(
                    start=int(start) if isinstance(start, (int, float)) else 0,
                    end=int(end) if isinstance(end, (int, float)) else 0,
                    quote=quote,
                )
            )
    return spans[:3]


def parse_response(text: str, request: GradeRequest) -> list[CriterionGrade]:
    payload = _extract_json(text)
    raw_criteria = payload.get("criteria")
    if not isinstance(raw_criteria, list) or not raw_criteria:
        raise GradeParseError("Model response had no criteria array")

    expected = [criterion.id for criterion in request.rubric]
    by_id: dict[str, CriterionGrade] = {}
    for item in raw_criteria:
        if not isinstance(item, dict):
            raise GradeParseError("A criterion entry was not an object")
        criterion_id = item.get("criterion_id")
        if not isinstance(criterion_id, str) or not criterion_id:
            raise GradeParseError("A criterion entry lacked criterion_id")
        if criterion_id not in expected:
            raise GradeParseError(f"Unknown criterion_id {criterion_id!r}")
        if criterion_id in by_id:
            raise GradeParseError(f"Duplicate criterion_id {criterion_id!r}")
        points = item.get("points")
        if not isinstance(points, (int, float)):
            raise GradeParseError(f"Non-numeric points for {criterion_id!r}")
        confidence = item.get("confidence", 0.5)
        rationale = item.get("rationale", "")
        by_id[criterion_id] = CriterionGrade(
            criterion_id=criterion_id,
            points=float(points),
            rationale=rationale if isinstance(rationale, str) else "",
            cited_spans=_coerce_spans(item.get("cited_spans")),
            confidence=(
                max(0.0, min(1.0, float(confidence)))
                if isinstance(confidence, (int, float))
                else 0.5
            ),
        )

    missing = [criterion_id for criterion_id in expected if criterion_id not in by_id]
    if missing:
        raise GradeParseError(f"Missing criteria in response: {missing}")
    return [by_id[criterion_id] for criterion_id in expected]


class ClaudeGraderClient:
    name = "llm"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        timeout_seconds: float | None = None,
        max_retries: int = 3,
        client: Any | None = None,
        sleep: Callable[[float], None] = time.sleep,
        random_fn: Callable[[], float] = random.random,
        on_usage: Callable[[Any], None] | None = None,
    ) -> None:
        self._on_usage = on_usage
        # DeepSeek thinks by default, which this task does not need.
        self._options: dict[str, Any] = (
            {"thinking": {"type": "disabled"}} if os.environ.get("ANTHROPIC_BASE_URL") else {}
        )
        self.api_key = api_key if api_key is not None else os.environ.get("ANTHROPIC_API_KEY")
        self.model = model or os.environ.get("GRADER_MODEL", DEFAULT_MODEL)
        self.model_version = self.model
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else float(os.environ.get("GRADER_TIMEOUT_SECONDS", "45"))
        )
        self.max_retries = max(1, max_retries)
        self._sleep = sleep
        self._random = random_fn
        self.base_delay = float(os.environ.get("GRADER_RETRY_BASE_SECONDS", "0.5"))

        if client is not None:
            self._client = client
        elif self.api_key:
            self._client = anthropic.Anthropic(
                api_key=self.api_key, timeout=self.timeout_seconds
            )
        else:
            self._client = None

    @property
    def configured(self) -> bool:
        return self._client is not None

    def grade(self, request: GradeRequest, prompt: str) -> list[CriterionGrade]:
        if self._client is None:
            raise GraderUnavailable(
                "ANTHROPIC_API_KEY is not set; the Claude tier cannot run"
            )

        last_error: Exception | None = None
        parse_failure = False

        for attempt in range(self.max_retries):
            try:
                message = self._client.messages.create(
                    model=self.model,
                    max_tokens=3000,
                    temperature=0,
                    system=SYSTEM_PROMPT,
                    messages=[{"role": "user", "content": prompt}],
                    timeout=self.timeout_seconds,
                    **self._options,
                )
                if self._on_usage is not None:
                    self._on_usage(message.usage)
                return parse_response(_extract_text(message), request)
            except GradeParseError as exc:
                last_error = exc
                parse_failure = True
            except Exception as exc:  # network, timeout, rate limit, auth
                last_error = exc

            if attempt < self.max_retries - 1:
                delay = self.base_delay * (2**attempt) + self._random() * 0.25
                self._sleep(delay)

        message = (
            f"Claude grading failed after {self.max_retries} attempts: "
            f"{type(last_error).__name__}: {last_error}"
        )
        if parse_failure:
            raise GradeParseError(message) from last_error
        raise GraderUnavailable(message) from last_error
