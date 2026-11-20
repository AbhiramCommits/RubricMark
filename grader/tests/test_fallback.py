from __future__ import annotations

from app.clients.fallback import FallbackGraderClient
from app.schemas import GradeRequest, RubricLevel

from tests.conftest import criterion, make_request


def test_fallback_is_byte_identical_across_runs() -> None:
    request = make_request()
    client = FallbackGraderClient()
    first = client.grade(request, "")
    second = client.grade(request, "")
    assert [item.model_dump_json() for item in first] == [
        item.model_dump_json() for item in second
    ]


def test_every_cited_span_is_exact_and_in_bounds() -> None:
    request = make_request()
    grades = FallbackGraderClient().grade(request, "")
    assert grades
    for grade in grades:
        assert grade.cited_spans, f"expected at least one span for {grade.criterion_id}"
        for span in grade.cited_spans:
            assert 0 <= span.start < span.end <= len(request.submission_text)
            assert request.submission_text[span.start : span.end] == span.quote


def test_empty_submission_scores_zero_without_spans() -> None:
    request = make_request(text="")
    grades = FallbackGraderClient().grade(request, "")
    assert len(grades) == 2
    assert all(grade.points == 0 for grade in grades)
    assert all(grade.cited_spans == [] for grade in grades)


def test_points_never_exceed_rubric_maximum() -> None:
    request = make_request(criteria=[criterion("c1", max_points=3)])
    grades = FallbackGraderClient().grade(request, "")
    assert 0 <= grades[0].points <= 3


def test_short_text_scores_no_higher_than_full_text() -> None:
    full = make_request()
    short = make_request(text="School should be four days. It is good.")
    full_grades = FallbackGraderClient().grade(full, "")
    short_grades = FallbackGraderClient().grade(short, "")
    assert sum(item.points for item in short_grades) <= sum(
        item.points for item in full_grades
    )


def test_off_topic_text_is_capped_low() -> None:
    off_topic = make_request(
        text=(
            "My favourite video game has three characters. The first character is a "
            "wizard with a blue hat. The second character runs very fast and jumps "
            "over walls. I play it every weekend with my friends. The graphics are "
            "bright and the music is catchy. I think everyone should play it because "
            "it is fun and the levels are challenging."
        )
    )
    grades = FallbackGraderClient().grade(off_topic, "")
    assert sum(item.points for item in grades) <= 6


def test_nearest_rubric_level_is_used() -> None:
    request = make_request(criteria=[criterion("c1", max_points=4)])
    grades = FallbackGraderClient().grade(request, "")
    assert grades[0].points in {0, 1, 2, 3, 4}


def test_descriptor_levels_without_points_are_tolerated() -> None:
    custom = criterion("c1")
    custom.level_descriptors = [RubricLevel(level=0, points=0, descriptor="x")]
    request: GradeRequest = make_request(criteria=[custom])
    grades = FallbackGraderClient().grade(request, "")
    assert 0 <= grades[0].points <= 4
