import { describe, expect, it } from "vitest";
import { highlightSpans } from "@/lib/highlights";

describe("highlightSpans", () => {
  it("reconstructs the original text exactly", () => {
    const text = "Students need rest. A shorter week can help.";
    const segments = highlightSpans(text, [
      {
        criterionId: "c1",
        criterionName: "Thesis",
        tone: 0,
        spans: [{ start: 0, end: 19, quote: "Students need rest." }],
      },
    ]);
    expect(segments.map((segment) => segment.text).join("")).toBe(text);
  });

  it("combines overlapping spans into one segment with several marks", () => {
    const segments = highlightSpans("abcdef", [
      {
        criterionId: "a",
        criterionName: "A",
        tone: 0,
        spans: [{ start: 1, end: 4, quote: "bcd" }],
      },
      {
        criterionId: "b",
        criterionName: "B",
        tone: 1,
        spans: [{ start: 3, end: 5, quote: "de" }],
      },
    ]);

    const combined = segments.find(
      (segment) => segment.marks.length === 2,
    );
    expect(combined?.text).toBe("d");
    expect(combined?.marks.map((mark) => mark.id)).toEqual(["a", "b"]);
    expect(segments.map((segment) => segment.text).join("")).toBe("abcdef");
  });

  it("drops out-of-bounds spans without throwing", () => {
    const segments = highlightSpans("abcdef", [
      {
        criterionId: "bad",
        criterionName: "Bad",
        tone: 0,
        spans: [
          { start: -4, end: 2, quote: "not-in-the-text" },
          { start: 4, end: 999, quote: "also-absent" },
        ],
      },
      {
        criterionId: "good",
        criterionName: "Good",
        tone: 1,
        spans: [{ start: 0, end: 3, quote: "abc" }],
      },
    ]);

    expect(segments.map((segment) => segment.text).join("")).toBe("abcdef");
    expect(segments.flatMap((segment) => segment.marks).map((mark) => mark.id)).toEqual([
      "good",
    ]);
  });

  it("repairs a span from its quote when offsets are wrong", () => {
    const text = "Students need rest. A shorter week can help.";
    const segments = highlightSpans(text, [
      {
        criterionId: "c1",
        criterionName: "Thesis",
        tone: 0,
        spans: [{ start: 500, end: 501, quote: "shorter week" }],
      },
    ]);
    const marked = segments.filter((segment) => segment.marks.length > 0);
    expect(marked.map((segment) => segment.text).join("")).toBe("shorter week");
  });

  it("finds the quote when an emoji shifts the grader's offsets", () => {
    const text = "Buses help 🚌🚌 people. Buses help cities.";
    const quote = "Buses help cities";
    // The grader counts each emoji as one character.
    const start = [...text.slice(0, text.indexOf(quote))].length;
    const segments = highlightSpans(text, [
      {
        criterionId: "c1",
        criterionName: "Claim",
        tone: 0,
        spans: [{ start, end: start + quote.length, quote }],
      },
    ]);
    expect(segments.filter((s) => s.marks.length > 0).map((s) => s.text)).toEqual([quote]);
  });

  it("returns no segments for empty text", () => {
    expect(highlightSpans("", [])).toEqual([]);
  });

  it("merges adjacent segments that carry the same mark", () => {
    const segments = highlightSpans("abcdef", [
      {
        criterionId: "a",
        criterionName: "A",
        tone: 0,
        spans: [{ start: 0, end: 3, quote: "abc" }, { start: 3, end: 4, quote: "d" }],
      },
    ]);
    expect(segments.length).toBe(2);
    expect(segments[0].text).toBe("abcd");
    expect(segments[0].marks).toHaveLength(1);
  });
});
