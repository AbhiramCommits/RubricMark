import { z } from "zod";

export const uuidSchema = z.string().uuid();

export const citedSpanSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  quote: z.string(),
});

export const citedSpansSchema = z.array(citedSpanSchema).max(20);

export const roleSchema = z.enum(["teacher", "student"]);

export const levelDescriptorSchema = z.object({
  level: z.number().int().min(0).max(10),
  points: z.number().min(0).max(10),
  label: z.string().trim().min(1).max(40),
  descriptor: z.string().trim().max(2000),
});

export const rubricCriterionInputSchema = z.object({
  name: z.string().trim().min(1, "Criterion name is required").max(120),
  description: z.string().trim().max(2000).default(""),
  maxPoints: z.number().min(1, "Max points must be at least 1").max(20),
  levelDescriptors: z.array(levelDescriptorSchema).max(21),
});

export const rubricDraftSchema = z
  .object({
    assignmentId: uuidSchema,
    criteria: z
      .array(rubricCriterionInputSchema)
      .min(1, "A rubric needs at least one criterion")
      .max(12, "A rubric can have at most 12 criteria"),
  })
  .superRefine((value, ctx) => {
    value.criteria.forEach((criterion, index) => {
      const seen = new Set<number>();
      criterion.levelDescriptors.forEach((descriptor) => {
        if (descriptor.points > criterion.maxPoints) {
          ctx.addIssue({
            code: "custom",
            message: `Criterion ${index + 1} has a level above its max points`,
            path: ["criteria", index, "levelDescriptors"],
          });
        }
        if (seen.has(descriptor.level)) {
          ctx.addIssue({
            code: "custom",
            message: `Criterion ${index + 1} repeats a level`,
            path: ["criteria", index, "levelDescriptors"],
          });
        }
        seen.add(descriptor.level);
      });
    });
  });

export type RubricDraft = z.infer<typeof rubricDraftSchema>;
export type RubricCriterionInput = z.infer<typeof rubricCriterionInputSchema>;

export const submissionInputSchema = z.object({
  assignmentId: uuidSchema,
  body: z
    .string()
    .trim()
    .min(1, "Write something before submitting.")
    .max(20000, "Submissions are limited to 20,000 characters."),
});

export const sessionSwitchSchema = z.object({
  role: roleSchema.default("teacher"),
  student: uuidSchema.optional(),
  next: z
    .string()
    .max(500)
    .refine((value) => value.startsWith("/") && !value.startsWith("//"), {
      message: "next must be a local path",
    })
    .optional(),
});

export const runRequestSchema = z.object({
  assignmentId: uuidSchema,
  tier: z.enum(["auto", "llm", "fallback"]).optional(),
});

export const overrideInputSchema = z.object({
  criterionScoreId: uuidSchema,
  correctedPoints: z.number().min(0),
  note: z.string().trim().max(2000).optional(),
});

export const overrideBatchSchema = z.object({
  gradeId: uuidSchema,
  overrides: z.array(overrideInputSchema).max(20),
});

export const releaseSchema = z.object({
  gradeId: uuidSchema,
});
