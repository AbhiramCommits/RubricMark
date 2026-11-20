"""Deterministic, rubric-only grading with no model call.

The fallback tier is a real grader, not a stub: it scores lexical alignment with
the rubric level descriptors, then blends in structural signals (length versus
the assignment minimum, paragraph and sentence structure, evidence markers, and
required-term coverage). Citations are chosen from the highest-overlap sentences
and are always exact substrings of the submission.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass

from app.clients.base import GraderUnavailable
from app.schemas import CitedSpan, CriterionGrade, GradeRequest, RubricCriterion

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "because", "been", "but", "by",
    "can", "could", "did", "do", "does", "for", "from", "had", "has", "have",
    "he", "her", "hers", "him", "his", "how", "i", "if", "in", "into", "is",
    "it", "its", "may", "me", "might", "more", "most", "must", "my", "no",
    "not", "of", "on", "or", "our", "ours", "should", "so", "some", "such",
    "than", "that", "the", "their", "theirs", "them", "then", "there", "these",
    "they", "this", "those", "to", "was", "we", "were", "what", "when", "where",
    "which", "while", "who", "will", "with", "would", "you", "your", "yours",
    "about", "after", "all", "also", "any", "both", "each", "few", "just",
    "only", "other", "over", "same", "very", "using", "use", "used", "one",
    "two", "three", "etc", "per", "within", "without", "whether", "although",
    "however", "therefore", "thus", "still", "yet", "even", "much", "many",
}

EVIDENCE_MARKERS = (
    "for example", "for instance", "according to", "research", "studies",
    "study", "data", "survey", "statistic", "percent", "%", "evidence",
    "reported", "found that", "source", "cost", "dollars", "$", "budget",
    "district reported", "measured",
)

TRANSITIONS = (
    "first", "second", "third", "next", "finally", "however", "therefore",
    "in addition", "moreover", "as a result", "in conclusion", "for example",
    "on the other hand", "consequently", "meanwhile", "although",
)

STANCE_MARKERS = (
    "should", "must", "ought", "i believe", "we believe", "i argue",
    "we should", "should not", "shouldn't", "propose", "recommend",
    "the position", "this essay argues", "this letter argues", "it is clear",
)

COUNTER_MARKERS = (
    "opponents", "critics", "skeptics", "some may argue", "some argue",
    "others argue", "some people will say", "some people might say",
    "some people may say", "may argue", "might argue", "could argue",
    "although", "on the other hand", "however", "while it is true",
    "counterargument", "objection", "worry", "worries", "concern",
    "concerns", "some residents", "business owners", "fair question",
)

REBUTTAL_MARKERS = (
    "but", "however", "yet", "nevertheless", "still", "in response",
    "rather", "instead", "even so", "nonetheless", "the evidence shows",
    "this concern", "that concern", "that fear", "those problems",
    "can be addressed", "can be solved", "is a fair", "real, but",
    "should", "can keep", "can pair", "can respond", "can offer",
)

FORMAL_MARKERS = (
    "dear", "council", "councilmembers", "respectfully", "sincerely",
    "residents", "city", "municipal", "proposal", "regarding", "thank you",
)

INFORMAL_MARKERS = (
    "gonna", "wanna", "kinda", "stuff", "a lot", "super", "totally", "guys",
    "yeah", "okay", "ok", "like,", "basically",
)

_SENTENCE_RE = re.compile(r"[^.!?\n]+[.!?]*")
_WORD_RE = re.compile(r"[A-Za-z][A-Za-z'-]*")


@dataclass(frozen=True)
class Sentence:
    start: int
    end: int
    text: str
    tokens: frozenset[str]


@dataclass(frozen=True)
class Level:
    points: float
    label: str
    descriptor: str
    tokens: frozenset[str]


def _stem(word: str) -> str:
    word = word.lower().strip("'-")
    if len(word) > 4 and word.endswith("ies"):
        word = word[:-3] + "y"
    elif len(word) > 5 and word.endswith("ing"):
        word = word[:-3]
    elif len(word) > 4 and word.endswith("ed"):
        word = word[:-2]
    elif len(word) > 4 and word.endswith("es"):
        word = word[:-2]
    elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    elif len(word) > 5 and word.endswith("ly"):
        word = word[:-2]
    if len(word) > 3 and word.endswith("e"):
        word = word[:-1]
    return word


def _tokens(text: str) -> list[str]:
    return [
        _stem(match.group(0))
        for match in _WORD_RE.finditer(text)
        if match.group(0).lower() not in STOPWORDS
    ]


def _token_set(text: str) -> set[str]:
    return set(_tokens(text))


def _split_sentences(text: str) -> list[Sentence]:
    sentences: list[Sentence] = []
    for match in _SENTENCE_RE.finditer(text):
        start, end = match.start(), match.end()
        while start < end and text[start].isspace():
            start += 1
        while end > start and text[end - 1].isspace():
            end -= 1
        if end - start < 2:
            continue
        quote = text[start:end]
        sentences.append(
            Sentence(
                start=start,
                end=end,
                text=quote,
                tokens=frozenset(_token_set(quote)),
            )
        )
    return sentences


def _count_markers(text: str, markers: tuple[str, ...]) -> int:
    lowered = text.lower()
    return sum(lowered.count(marker) for marker in markers)


def _paragraph_count(text: str) -> int:
    blocks = [block for block in re.split(r"\n\s*\n", text) if block.strip()]
    if blocks:
        return len(blocks)
    return 1 if text.strip() else 0


CLIMATE_TOPIC_TERMS = {
    "climate", "environment", "environmental", "emission", "emissions",
    "energy", "solar", "compost", "composting", "tree", "trees", "bike",
    "bikes", "flood", "flooding", "stormwater", "pollution", "recycle",
    "recycling", "electric", "green", "bus", "buses", "runoff", "heat",
    "carbon", "waste", "sustainable",
}


def _topic_anchors(title: str) -> set[str]:
    """Terms that a submission must touch to be about the assignment topic.

    This is deliberately small and explainable. It prevents a well-formatted
    letter about potholes from earning audience points on a climate assignment.
    """
    lowered = title.lower()
    if "climate" in lowered:
        return CLIMATE_TOPIC_TERMS
    if "school" in lowered and "week" in lowered:
        return {"four", "week", "friday", "calendar"}
    return _token_set(title)


def _level_points(criterion: RubricCriterion) -> list[Level]:
    levels: list[Level] = []
    for descriptor in criterion.level_descriptors:
        points = descriptor.points
        if points is None:
            points = float(descriptor.level)
        points = max(0.0, min(float(points), criterion.max_points))
        levels.append(
            Level(
                points=points,
                label=descriptor.label,
                descriptor=descriptor.descriptor,
                tokens=frozenset(_token_set(descriptor.descriptor)),
            )
        )

    if not levels:
        maximum = int(round(criterion.max_points))
        for point in range(maximum + 1):
            levels.append(
                Level(points=float(point), label="", descriptor="", tokens=frozenset())
            )
    return sorted(levels, key=lambda item: item.points)


def _descriptor_idf(levels: list[Level]) -> dict[str, float]:
    frequency: Counter[str] = Counter()
    for level in levels:
        for token in level.tokens:
            frequency[token] += 1
    return {
        token: math.log(1 + len(levels) / (1 + count)) + 1.0
        for token, count in frequency.items()
    }


def _lexical_match(
    levels: list[Level],
    submission_tokens: set[str],
    idf: dict[str, float],
) -> tuple[float, float]:
    """Return a blended descriptor level and its normalised confidence.

    A weighted mean over levels is deliberately used instead of a hard argmax:
    short level-0 descriptors otherwise win simply because they contain fewer
    words. The score is length-normalised so long descriptors are not penalised.
    """
    if not levels:
        return 0.0, 0.0

    candidates = [level for level in levels if level.points > 0] or levels
    scored: list[tuple[float, float]] = []
    for level in candidates:
        if not level.tokens:
            scored.append((level.points, 0.0))
            continue
        present = level.tokens & submission_tokens
        if not present:
            scored.append((level.points, 0.0))
            continue
        matched_weight = sum(idf.get(token, 1.0) for token in present)
        total_weight = sum(idf.get(token, 1.0) for token in level.tokens)
        normalised = matched_weight / math.sqrt(max(total_weight, 1.0))
        coverage = matched_weight / max(total_weight, 1.0)
        scored.append((level.points, normalised + 0.35 * coverage))

    total_score = sum(score for _, score in scored)
    if total_score <= 0:
        # No descriptor vocabulary matched at all. Lean on structure instead.
        return 0.0, 0.0

    weighted = sum(points * score for points, score in scored) / total_score
    max_points = max(level.points for level in levels) or 1.0
    return weighted, max(0.0, min(1.0, weighted / max_points))


def _nearest_level(levels: list[Level], target: float) -> Level:
    if not levels:
        return Level(points=round(target, 2), label="", descriptor="", tokens=frozenset())
    return min(levels, key=lambda item: (abs(item.points - target), item.points))


def _choose_spans(
    text: str,
    sentences: list[Sentence],
    criterion: RubricCriterion,
    level_tokens: set[str],
    idf: dict[str, float],
    points: float,
    evidence_hit: int,
) -> list[CitedSpan]:
    if points <= 0 or not sentences:
        return []

    criterion_tokens = _token_set(f"{criterion.name} {criterion.description}")
    name = criterion.name.lower()
    lowered = text.lower()
    wants_evidence = "evidence" in name or "support" in name
    wants_stance = any(word in name for word in ("thesis", "claim", "position", "audience"))
    wants_counter = "counter" in name

    scored: list[tuple[float, Sentence]] = []
    for sentence in sentences:
        if len(sentence.tokens) < 4:
            continue
        matched_level = sum(idf.get(token, 1.0) for token in sentence.tokens & level_tokens)
        matched_criterion = len(sentence.tokens & criterion_tokens)
        score = matched_level / math.sqrt(len(sentence.tokens) + 1)
        score += 0.9 * matched_criterion
        if wants_evidence and _count_markers(sentence.text, EVIDENCE_MARKERS):
            score += 1.4
        if wants_stance and _count_markers(sentence.text, STANCE_MARKERS):
            score += 1.2
        if wants_counter and _count_markers(sentence.text, COUNTER_MARKERS):
            score += 1.4
        if len(sentence.tokens) > 45:
            score -= 0.6
        if score > 0.15:
            scored.append((score, sentence))

    if not scored:
        # Prose-quality criteria rarely share vocabulary with a submission. When
        # no sentence clears the threshold, cite the first substantial sentences
        # so a positive score still points at the evidence a teacher can check.
        candidates = [sentence for sentence in sentences if len(sentence.tokens) >= 4]
        if not candidates:
            return []
        chosen_fallback = candidates[:2] if points >= 2 else candidates[:1]
        return [
            CitedSpan(start=sentence.start, end=sentence.end, quote=sentence.text)
            for sentence in chosen_fallback
        ]

    scored.sort(key=lambda item: (-item[0], item[1].start))
    chosen = sorted(scored[:2], key=lambda item: item[1].start)
    spans: list[CitedSpan] = []
    for _, sentence in chosen:
        spans.append(CitedSpan(start=sentence.start, end=sentence.end, quote=sentence.text))
    return spans


def _rationale(
    criterion: RubricCriterion,
    points: float,
    label: str,
    words: int,
    paragraphs: int,
    evidence_hit: int,
    required_coverage: float,
    lexical_points: float,
    feature_points: float,
) -> str:
    level_text = f" ({label})" if label else ""
    disagreement = abs(lexical_points - feature_points) >= 0.75
    second = (
        f"Descriptor vocabulary pointed to {lexical_points:.1f} points while structural "
        f"signals suggested {feature_points:.1f}, so the final score balances both."
        if disagreement
        else "Descriptor vocabulary and structural signals point to the same level."
    )
    return (
        f"Awarded {points:g}/{criterion.max_points:g}{level_text}. "
        f"The response is {words} words across {paragraphs} paragraph(s) with "
        f"{evidence_hit} evidence marker(s); {round(required_coverage * 100)}% of this "
        f"criterion's key terms appear. {second}"
    )


class FallbackGraderClient:
    """Fully deterministic rubric-only scorer. Never touches the network."""

    name = "fallback"
    model_version = "fallback-rubric-v1"

    def grade(self, request: GradeRequest, prompt: str) -> list[CriterionGrade]:
        del prompt  # the fallback tier deliberately makes no model call
        text = request.submission_text or ""
        words = len(re.findall(r"\S+", text))
        if words == 0:
            return [
                CriterionGrade(
                    criterion_id=criterion.id,
                    points=0.0,
                    rationale="The submission is empty, so this criterion cannot be demonstrated.",
                    cited_spans=[],
                    confidence=0.2,
                )
                for criterion in request.rubric
            ]

        sentences = _split_sentences(text)
        submission_tokens = set(_tokens(text))
        paragraphs = _paragraph_count(text)
        evidence_hit = _count_markers(text, EVIDENCE_MARKERS)
        transition_hit = _count_markers(text, TRANSITIONS)
        stance_hit = _count_markers(text, STANCE_MARKERS)
        counter_hit = _count_markers(text, COUNTER_MARKERS)
        rebuttal_hit = _count_markers(text, REBUTTAL_MARKERS)
        formal_hit = _count_markers(text, FORMAL_MARKERS)
        informal_hit = _count_markers(text, INFORMAL_MARKERS)

        expected_words = max(request.min_words or 0, 150)
        length_signal = min(1.0, words / expected_words)
        structure_signal = min(
            1.0,
            0.65 * min(paragraphs / 3.0, 1.0)
            + 0.35 * min(len(sentences) / 8.0, 1.0),
        )
        evidence_signal = min(1.0, evidence_hit / 4.0)
        topic_anchors = _topic_anchors(request.assignment_title or "")
        topic_hit = bool(topic_anchors & submission_tokens)

        grades: list[CriterionGrade] = []
        for criterion in request.rubric:
            levels = _level_points(criterion)
            max_points = max(
                (level.points for level in levels), default=criterion.max_points
            ) or 1.0
            idf = _descriptor_idf(levels)

            lexical_points, lexical_norm = _lexical_match(
                levels, submission_tokens, idf
            )

            required_tokens = _token_set(f"{criterion.name} {criterion.description}")
            required_coverage = (
                len(required_tokens & submission_tokens) / len(required_tokens)
                if required_tokens
                else 1.0
            )
            quality = (
                0.28 * length_signal
                + 0.24 * structure_signal
                + 0.20 * evidence_signal
                + 0.13 * required_coverage
                + 0.15 * lexical_norm
            )
            feature_points = quality * max_points
            score = 0.5 * feature_points + 0.5 * lexical_points

            name = criterion.name.lower()
            if any(word in name for word in ("thesis", "claim", "position", "audience")):
                score += 0.7 if stance_hit else -0.9
                if words < 50:
                    score -= 1.0
            if "evidence" in name or "support" in name:
                score += (evidence_signal - 0.5) * 1.5
                if evidence_hit == 0:
                    score -= 0.5
            if any(word in name for word in ("organi", "coherence", "structure")):
                score += (structure_signal - 0.5) * 1.6
                if transition_hit >= 2:
                    score += 0.4
                if paragraphs < 2 and words > 100:
                    score -= 0.5
            if any(word in name for word in ("convention", "language", "clarity")):
                average_sentence = words / max(1, len(sentences))
                if 8 <= average_sentence <= 30:
                    score += 0.2
                if average_sentence > 45:
                    score -= 0.8
            if "counter" in name:
                if counter_hit and rebuttal_hit:
                    score += 1.0
                elif counter_hit:
                    score += 0.2
                else:
                    score = min(score, 1.4)
            if "audience" in name:
                if formal_hit:
                    score += 0.5
                if informal_hit:
                    score -= 0.6
            if topic_anchors and not topic_hit and words > 20:
                score = min(score, 1.0)

            target = max(0.0, min(max_points, score))
            selected = _nearest_level(levels, target)
            points = max(0.0, min(criterion.max_points, selected.points))
            label = selected.label or selected.descriptor.split(".")[0][:60]

            spans = _choose_spans(
                text,
                sentences,
                criterion,
                set(selected.tokens),
                idf,
                points,
                evidence_hit,
            )

            agreement = 1.0 - min(
                1.0, abs(feature_points - lexical_points) / max(1.0, max_points)
            )
            confidence = round(0.4 + 0.45 * agreement, 3)

            grades.append(
                CriterionGrade(
                    criterion_id=criterion.id,
                    points=points,
                    rationale=_rationale(
                        criterion,
                        points,
                        label,
                        words,
                        paragraphs,
                        evidence_hit,
                        required_coverage,
                        lexical_points,
                        feature_points,
                    ),
                    cited_spans=spans,
                    confidence=max(0.2, min(0.95, confidence)),
                )
            )

        return grades


def grade_with_fallback(request: GradeRequest) -> list[CriterionGrade]:
    """Convenience function used by tests and callers that want this tier only."""
    if not request.rubric:
        raise GraderUnavailable("A rubric is required")
    return FallbackGraderClient().grade(request, "")
