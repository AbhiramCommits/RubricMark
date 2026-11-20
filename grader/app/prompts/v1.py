"""Prompt builders, versioned so every grade can name the exact prompt used."""

from __future__ import annotations

from app.schemas import GradeRequest

PROMPT_VERSION = "v1"

SYSTEM_PROMPT = """You are a meticulous writing assessor. You score each rubric \
criterion independently and you never invent evidence. Every citation must be a \
verbatim substring of the student's submission. You return only valid JSON."""


def render_criterion(request: GradeRequest) -> str:
    blocks: list[str] = []
    for index, criterion in enumerate(request.rubric, start=1):
        levels = "\n".join(
            f"    - {level.points:g} ({level.label or 'level'}): {level.descriptor}"
            for level in sorted(criterion.level_descriptors, key=lambda item: item.points)
        )
        blocks.append(
            "\n".join(
                [
                    f"{index}. criterion_id: {criterion.id}",
                    f"   name: {criterion.name}",
                    f"   what it measures: {criterion.description}",
                    f"   maximum points: {criterion.max_points:g}",
                    "   levels:",
                    levels or "    - (no level descriptors supplied)",
                ]
            )
        )
    return "\n\n".join(blocks)


def build_prompt(request: GradeRequest) -> str:
    """Render the full v1 prompt. Deterministic for identical requests."""
    title = request.assignment_title or "Untitled assignment"
    criterion_count = len(request.rubric)
    return f"""Grade the student submission against every rubric criterion.

ASSIGNMENT
{title}

RUBRIC ({criterion_count} criteria)
{render_criterion(request)}

SUBMISSION
<<<BEGIN SUBMISSION
{request.submission_text}
END SUBMISSION>>>

RULES
1. Score each criterion from 0 to its stated maximum, choosing the closest rubric
   level. Never exceed the maximum.
2. For each criterion, cite at least one and at most three spans that support the
   score. A span must be copied exactly, character for character, from the
   submission. Do not paraphrase inside a quote. Keep each quote to one or two
   sentences.
3. Explain in the rationale how the cited spans justify the chosen level.
4. If the submission is empty, off topic, or too short to demonstrate a
   criterion, say so and score accordingly. Do not invent evidence.
5. Return JSON only, matching this shape exactly:
{{
  "criteria": [
    {{
      "criterion_id": "<id from the rubric>",
      "points": <number>,
      "rationale": "<two or three sentences>",
      "cited_spans": [{{"quote": "<verbatim text from the submission>"}}],
      "confidence": <number between 0 and 1>
    }}
  ]
}}
Include every criterion exactly once, in rubric order.
"""


def get_prompt_builder(version: str):
    if version == "v1" or version == "":
        return build_prompt
    raise ValueError(f"Unknown prompt version: {version}")
