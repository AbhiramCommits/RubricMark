"""Shared fixtures for the grader test suite."""

from __future__ import annotations

from app.schemas import GradeRequest, RubricCriterion, RubricLevel

TEXT = (
    "A four-day school week should be adopted because it gives students and "
    "teachers time to recover. For example, a district in Colorado reported "
    "fewer absences after switching to a four-day schedule. Research from the "
    "state board found that attendance improved by 3 percent. Opponents worry "
    "about childcare, but the district can offer supervised study on the fifth "
    "day. In conclusion, the evidence shows that a shorter week can improve "
    "attendance without harming learning."
)


def criterion(
    criterion_id: str = "c1",
    name: str = "Thesis & Position",
    max_points: float = 4,
) -> RubricCriterion:
    return RubricCriterion(
        id=criterion_id,
        name=name,
        description="States a clear, arguable position and previews reasons.",
        max_points=max_points,
        level_descriptors=[
            RubricLevel(level=0, points=0, label="No evidence", descriptor="No position or off topic."),
            RubricLevel(level=1, points=1, label="Emerging", descriptor="A vague position with no reasons."),
            RubricLevel(level=2, points=2, label="Developing", descriptor="A broad claim with loose reasons."),
            RubricLevel(level=3, points=3, label="Proficient", descriptor="A clear arguable thesis previews reasons."),
            RubricLevel(level=4, points=4, label="Exemplary", descriptor="A nuanced compelling thesis frames a stake."),
        ],
    )


def make_request(
    *,
    text: str = TEXT,
    tier: str = "auto",
    submission_id: str | None = "sub-1",
    criteria: list[RubricCriterion] | None = None,
) -> GradeRequest:
    return GradeRequest(
        submission_id=submission_id,
        submission_text=text,
        rubric=criteria or [criterion(), criterion("c2", "Evidence & Support")],
        prompt_version="v1",
        tier=tier,  # type: ignore[arg-type]
        min_words=150,
        assignment_title="The Case for a Four-Day School Week",
    )
