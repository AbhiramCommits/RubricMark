import os
import random

from fastapi import FastAPI, HTTPException

from app.clients.base import GraderUnavailable
from app.grading import grade_submission
from app.schemas import (
    BatchGradeItem,
    BatchGradeRequest,
    BatchGradeResponse,
    GradeRequest,
    GradeResponse,
)

app = FastAPI(title="RubricMark grading service", version="1.0.0")


def _fail_rate() -> float:
    try:
        rate = float(os.environ.get("GRADER_FAIL_RATE", "0"))
    except ValueError:
        return 0.0
    return max(0.0, min(1.0, rate))


def _should_inject_failure() -> bool:
    rate = _fail_rate()
    return rate > 0 and random.random() < rate


@app.get("/health")
def health() -> dict[str, object]:
    """Liveness probe used by the web app and the batch worker."""
    return {
        "ok": True,
        "service": "grader",
        "tier": os.environ.get("GRADER_TIER", "auto"),
        "prompt_version": os.environ.get("PROMPT_VERSION", "v1"),
        "llm_configured": bool(os.environ.get("ANTHROPIC_API_KEY")),
        "fail_rate": _fail_rate(),
    }


@app.post("/grade", response_model=GradeResponse)
def grade(request: GradeRequest) -> GradeResponse:
    if _should_inject_failure():
        raise HTTPException(
            status_code=503, detail="Injected grading failure (GRADER_FAIL_RATE)"
        )
    try:
        return grade_submission(request)
    except GraderUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/grade/batch", response_model=BatchGradeResponse)
def grade_batch(batch: BatchGradeRequest) -> BatchGradeResponse:
    results: list[BatchGradeItem] = []
    for submission in batch.submissions:
        if _should_inject_failure():
            results.append(
                BatchGradeItem(
                    submission_id=submission.submission_id,
                    ok=False,
                    error="Injected grading failure (GRADER_FAIL_RATE)",
                )
            )
            continue
        try:
            result = grade_submission(submission)
            results.append(
                BatchGradeItem(
                    submission_id=submission.submission_id, ok=True, result=result
                )
            )
        except Exception as exc:  # one bad submission must not fail the batch
            results.append(
                BatchGradeItem(
                    submission_id=submission.submission_id, ok=False, error=str(exc)
                )
            )
    return BatchGradeResponse(results=results)
