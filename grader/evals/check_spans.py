"""Do the quotes behind a live score exist in the essay, and do they support the score?

Takes 30 criterion scores from reports/live.json (fixed seed). Python checks that each
quote is in the essay at the saved position. A second model judges the support.

    ANTHROPIC_BASE_URL=... ANTHROPIC_API_KEY=... python -m evals.check_spans
"""

from __future__ import annotations

import json
import random
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import anthropic

from evals.run_eval import LIVE_RESULTS, REPORT_DIR, load_dataset

JUDGE = "deepseek-v4-pro"
SYSTEM = (
    "You check the work of an essay grader. You get one rubric criterion, the essay, the score "
    "and the quotes given as support for it. Decide if the quotes support that score, meaning "
    "that a teacher who reads them sees why the essay got it. For a low score, a quote that shows "
    "the weakness is support. Reply with JSON only: "
    '{"verdict": "supports" | "partly" | "does not support", "reason": "<one sentence>"}'
)


def main() -> None:
    rubrics, rows = load_dataset()
    essays = {row["submission_id"]: row for row in rows}
    pool = [
        (item["submission_id"], score)
        for item in json.loads(LIVE_RESULTS.read_text(encoding="utf-8"))["results"]
        if item["repeat"] == 0 and "response" in item
        for score in item["response"]["criteria"]
    ]
    sample = random.Random(7).sample(pool, 30)
    client = anthropic.Anthropic()

    def check(entry: tuple[str, dict[str, Any]]) -> dict[str, Any]:
        submission_id, score = entry
        essay = essays[submission_id]
        text = essay["text"]
        criterion = next(
            c for c in rubrics[essay["assignment"]]["criteria"] if c["id"] == score["criterion_id"]
        )
        spans = score["cited_spans"]
        result: dict[str, Any] = {
            "submission_id": submission_id,
            "criterion": criterion["name"],
            "points": score["points"],
            "reference": essay["human"][
                [c["id"] for c in rubrics[essay["assignment"]]["criteria"]].index(criterion["id"])
            ],
            "quotes": [span["quote"] for span in spans],
            "in_text": sum(text[s["start"] : s["end"]] == s["quote"] for s in spans),
        }
        if not spans:
            return result | {"verdict": "no quote", "reason": score["rationale"]}
        levels = [
            {"points": level["points"], "descriptor": level["descriptor"]}
            for level in criterion["level_descriptors"]
        ]
        prompt = json.dumps(
            {
                "criterion": criterion["name"],
                "levels": levels,
                "essay": text,
                "score": score["points"],
                "quotes": result["quotes"],
            },
            ensure_ascii=False,
        )
        message = client.messages.create(
            model=JUDGE,
            max_tokens=4000,
            system=SYSTEM,
            messages=[{"role": "user", "content": prompt}],
        )
        answer = "".join(block.text for block in message.content if block.type == "text")
        return result | json.loads(answer[answer.index("{") : answer.rindex("}") + 1])

    with ThreadPoolExecutor(15) as threads:
        results = list(threads.map(check, sample))
    quotes = sum(len(item["quotes"]) for item in results)
    summary = {
        "judge": JUDGE,
        "scores": len(results),
        "quotes": quotes,
        "quotes_in_text": sum(item["in_text"] for item in results),
        "verdicts": {
            verdict: sum(item["verdict"] == verdict for item in results)
            for verdict in ("supports", "partly", "does not support", "no quote")
        },
    }
    (REPORT_DIR / "spans.json").write_text(
        json.dumps({"summary": summary, "results": results}, indent=1, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
