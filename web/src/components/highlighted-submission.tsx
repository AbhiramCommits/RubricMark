import {
  highlightSpans,
  type AnnotatedSpanGroup,
} from "@/lib/highlights";
import { highlightTone } from "@/lib/tones";

export function HighlightedSubmission({
  text,
  groups,
}: {
  text: string;
  groups: AnnotatedSpanGroup[];
}) {
  const segments = highlightSpans(text, groups);

  return (
    <div className="prose-submission rounded-md border border-line bg-background/50 p-4 text-[15px]">
      {segments.map((segment, index) => {
        if (segment.marks.length === 0) {
          return <span key={index}>{segment.text}</span>;
        }
        const primary = segment.marks[0];
        const tone = highlightTone(primary.tone);
        return (
          <mark
            key={index}
            title={segment.marks.map((mark) => mark.label).join(" · ")}
            style={{
              backgroundColor: tone.background,
              borderBottom: `2px solid ${tone.border}`,
              color: tone.text,
              borderRadius: "2px",
              padding: "0 1px",
            }}
          >
            {segment.text}
            {segment.marks.length > 1 ? (
              <sup className="ml-0.5 text-[9px] font-semibold">
                +{segment.marks.length - 1}
              </sup>
            ) : null}
          </mark>
        );
      })}
    </div>
  );
}
