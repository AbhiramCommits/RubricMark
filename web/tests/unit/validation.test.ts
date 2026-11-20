import { describe, expect, it } from "vitest";
import {
  overrideBatchSchema,
  rubricDraftSchema,
  runRequestSchema,
  submissionInputSchema,
} from "@/lib/validation";

const assignmentId = "22222222-2222-4222-8222-222222222221";

function criterion(overrides: Record<string, unknown> = {}) {
  return {
    name: "Thesis",
    description: "A clear claim.",
    maxPoints: 4,
    levelDescriptors: [
      { level: 0, points: 0, label: "None", descriptor: "Nothing." },
      { level: 3, points: 3, label: "Proficient", descriptor: "Clear." },
      { level: 4, points: 4, label: "Exemplary", descriptor: "Nuanced." },
    ],
    ...overrides,
  };
}

describe("rubricDraftSchema", () => {
  it("accepts a valid draft", () => {
    const result = rubricDraftSchema.safeParse({
      assignmentId,
      criteria: [criterion()],
    });
    expect(result.success).toBe(true);
  });

  it("rejects a rubric with no criteria", () => {
    const result = rubricDraftSchema.safeParse({ assignmentId, criteria: [] });
    expect(result.success).toBe(false);
  });

  it("rejects a level above the criterion maximum", () => {
    const result = rubricDraftSchema.safeParse({
      assignmentId,
      criteria: [
        criterion({
          levelDescriptors: [
            { level: 0, points: 0, label: "None", descriptor: "" },
            { level: 5, points: 5, label: "Over", descriptor: "" },
          ],
        }),
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects repeated levels", () => {
    const result = rubricDraftSchema.safeParse({
      assignmentId,
      criteria: [
        criterion({
          levelDescriptors: [
            { level: 2, points: 2, label: "A", descriptor: "" },
            { level: 2, points: 3, label: "B", descriptor: "" },
          ],
        }),
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty name", () => {
    const result = rubricDraftSchema.safeParse({
      assignmentId,
      criteria: [criterion({ name: "   " })],
    });
    expect(result.success).toBe(false);
  });
});

describe("submissionInputSchema", () => {
  it("trims the body", () => {
    const result = submissionInputSchema.parse({
      assignmentId,
      body: "  hello world  ",
    });
    expect(result.body).toBe("hello world");
  });

  it("rejects whitespace-only work", () => {
    const result = submissionInputSchema.safeParse({
      assignmentId,
      body: "   \n  ",
    });
    expect(result.success).toBe(false);
  });

  it("rejects work above 20,000 characters", () => {
    const result = submissionInputSchema.safeParse({
      assignmentId,
      body: "x".repeat(20_001),
    });
    expect(result.success).toBe(false);
  });
});

describe("runRequestSchema", () => {
  it("accepts the three tiers", () => {
    for (const tier of ["auto", "llm", "fallback"]) {
      expect(
        runRequestSchema.safeParse({ assignmentId, tier }).success,
      ).toBe(true);
    }
  });

  it("rejects an unknown tier", () => {
    expect(
      runRequestSchema.safeParse({ assignmentId, tier: "turbo" }).success,
    ).toBe(false);
  });
});

describe("overrideBatchSchema", () => {
  it("rejects negative corrected points", () => {
    const result = overrideBatchSchema.safeParse({
      gradeId: assignmentId,
      overrides: [
        {
          criterionScoreId: assignmentId,
          correctedPoints: -1,
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a note and a valid score", () => {
    const result = overrideBatchSchema.safeParse({
      gradeId: assignmentId,
      overrides: [
        {
          criterionScoreId: assignmentId,
          correctedPoints: 3,
          note: "Clearer than the AI allowed.",
        },
      ],
    });
    expect(result.success).toBe(true);
  });
});
