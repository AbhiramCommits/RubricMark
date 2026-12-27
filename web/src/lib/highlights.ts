export type TonalMark = {
  id: string;
  label: string;
  tone: number;
};

export type SpanInput = {
  start: number;
  end: number;
  quote?: string;
};

export type AnnotatedSpanGroup = {
  criterionId: string;
  criterionName: string;
  tone: number;
  spans: SpanInput[];
};

export type HighlightSegment = {
  text: string;
  marks: TonalMark[];
};

/** The occurrence of `quote` closest to `near`, or -1. */
function nearestIndex(text: string, quote: string, near: number): number {
  let best = -1;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  return best;
}

type NormalizedSpan = {
  start: number;
  end: number;
  mark: TonalMark;
};

function normalizeSpans(
  text: string,
  groups: AnnotatedSpanGroup[],
): NormalizedSpan[] {
  const normalized: NormalizedSpan[] = [];

  for (const group of groups) {
    const mark: TonalMark = {
      id: group.criterionId,
      label: group.criterionName,
      tone: group.tone,
    };

    for (const span of group.spans) {
      let start = span.start;
      let end = span.end;

      const hasValidRange =
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end > start &&
        end <= text.length;

      // The grader counts characters and JavaScript counts UTF-16 units, so an
      // emoji before the quote shifts the offsets.
      if (span.quote && (!hasValidRange || text.slice(start, end) !== span.quote)) {
        const found = nearestIndex(text, span.quote, start);
        if (found >= 0) {
          start = found;
          end = found + span.quote.length;
        }
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end <= start ||
        end > text.length
      ) {
        // Out-of-bounds spans are dropped rather than throwing or slicing
        // implicitly. A broken citation must never crash the feedback page.
        continue;
      }

      normalized.push({ start, end, mark });
    }
  }

  return normalized.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Converts character spans into non-overlapping text segments. Overlapping
 * citations become one segment with several marks, so the prose is rendered
 * exactly once. The output always reconstructs the original text.
 */
export function highlightSpans(
  text: string,
  groups: AnnotatedSpanGroup[],
): HighlightSegment[] {
  if (text.length === 0) return [];

  const spans = normalizeSpans(text, groups);
  if (spans.length === 0) return [{ text, marks: [] }];

  const boundaries = new Set<number>([0, text.length]);
  for (const span of spans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  const points = [...boundaries].sort((a, b) => a - b);

  const segments: HighlightSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (end <= start) continue;

    const marksById = new Map<string, TonalMark>();
    for (const span of spans) {
      if (span.start <= start && span.end >= end) {
        marksById.set(span.mark.id, span.mark);
      }
    }

    const marks = [...marksById.values()].sort((a, b) => a.tone - b.tone);
    const segmentText = text.slice(start, end);
    const previous = segments[segments.length - 1];
    const sameMarks =
      previous &&
      previous.marks.length === marks.length &&
      previous.marks.every((mark, i) => mark.id === marks[i]?.id);

    if (sameMarks && previous) {
      previous.text += segmentText;
    } else {
      segments.push({ text: segmentText, marks });
    }
  }

  return segments;
}
