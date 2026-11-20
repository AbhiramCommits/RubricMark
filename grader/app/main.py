import os

from fastapi import FastAPI

app = FastAPI(title="RubricMark grading service", version="1.0.0")


@app.get("/health")
def health() -> dict[str, object]:
    """Liveness probe used by the web app and the batch worker."""
    return {
        "ok": True,
        "service": "grader",
        "tier": os.environ.get("GRADER_TIER", "auto"),
        "prompt_version": os.environ.get("PROMPT_VERSION", "v1"),
        "llm_configured": bool(os.environ.get("ANTHROPIC_API_KEY")),
    }
