"""Build the mock replay fixtures from the human-labeled set.

IMPORTANT: these are synthetic fixtures, not recorded Claude output. Each score
starts from the human label and is shifted by a deterministic, documented hash
rule (roughly one in five criterion scores moves by one point). This gives the
mock tier a realistic, non-perfect replay signal and exercises the full parse,
span-verification, and persistence path. Never present these as live API output.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
FIXTURES = ROOT / "fixtures" / "replay.json"
SENTENCE_RE = re.compile(r"[^.!?\n]+[.!?]*")

RATIONALE_BY_POINTS = {
    0: "Synthetic replay fixture: the submission does not demonstrate this criterion.",
    1: "Synthetic replay fixture: an emerging attempt is visible, but the evidence is thin.",
    2: "Synthetic replay fixture: a developing response with partial support.",
    3: "Synthetic replay fixture: a proficient response that meets the criterion.",
    4: "Synthetic replay fixture: an exemplary, well-supported response.",
}


def sentences(text: str) -> list[tuple[int, int, str]]:
    found: list[tuple[int, int, str]] = []
    for match in SENTENCE_RE.finditer(text):
        start, end = match.start(), match.end()
        while start < end and text[start].isspace():
            start += 1
        while end > start and text[end - 1].isspace():
            end -= 1
        quote = text[start:end]
        if len(quote.split()) >= 4:
            found.append((start, end, quote))
    return found


def choose_spans(text: str, maximum: int) -> list[dict[str, object]]:
    candidates = sentences(text)
    if not candidates:
        return []
    with_evidence = [
        item
        for item in candidates
        if re.search(
            r"\b(research|data|percent|study|report|according|example|cost|survey|\d)",
            item[2],
            re.IGNORECASE,
        )
    ]
    chosen: list[tuple[int, int, str]] = []
    if with_evidence:
        chosen.append(with_evidence[0])
    if candidates:
        chosen.append(candidates[0])
    unique: list[tuple[int, int, str]] = []
    seen: set[int] = set()
    for item in chosen:
        if item[0] in seen:
            continue
        seen.add(item[0])
        unique.append(item)
    return [
        {"start": start, "end": end, "quote": quote}
        for start, end, quote in sorted(unique, key=lambda item: item[0])[:maximum]
    ]


def perturbed_score(request_id: str, criterion_id: str, human: int, maximum: int) -> int:
    digest = hashlib.sha256(f"{request_id}:{criterion_id}".encode("utf-8")).digest()
    byte = digest[0]
    score = human
    if byte % 9 == 0 and score > 0:
        score -= 1
    elif byte % 13 == 0 and score < maximum:
        score += 1
    return max(0, min(maximum, score))


def main() -> None:
    rubrics = json.loads((DATA / "rubrics.json").read_text(encoding="utf-8"))
    rows = [
        json.loads(line)
        for line in (DATA / "labeled_set.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]

    fixtures: dict[str, object] = {}
    for row in rows:
        assignment = rubrics[row["assignment"]]
        is_adversarial = "adversarial" in row["tags"] or "prompt_injection" in row["tags"]
        criteria = []
        for index, criterion in enumerate(assignment["criteria"]):
            maximum = int(round(criterion["max_points"]))
            human = int(row["human"][index])
            points = perturbed_score(
                row["submission_id"], criterion["id"], human, maximum
            )
            spans = (
                []
                if is_adversarial or not row["text"].strip()
                else choose_spans(row["text"], 2)
            )
            confidence = 0.8 + (hashlib.sha256(
                f"{row['submission_id']}:{criterion['id']}:c".encode("utf-8")
            ).digest()[0] % 15) / 100
            criteria.append(
                {
                    "criterion_id": criterion["id"],
                    "points": points,
                    "rationale": RATIONALE_BY_POINTS[points],
                    "cited_spans": spans,
                    "confidence": round(confidence, 2),
                }
            )
        fixtures[row["submission_id"]] = {"criteria": criteria}

    FIXTURES.parent.mkdir(parents=True, exist_ok=True)
    FIXTURES.write_text(
        json.dumps(fixtures, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(f"Wrote {len(fixtures)} synthetic replay fixtures to {FIXTURES}")


if __name__ == "__main__":
    main()
