"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { releaseGrade, saveOverrides } from "@/lib/db/repos/review";
import { messageFromError } from "@/lib/errors";
import { overrideBatchSchema, releaseSchema } from "@/lib/validation";

export type ReviewActionResult =
  | { ok: true; message: string; submissionId: string; saved: number }
  | { ok: false; error: string };

export async function saveOverridesAction(
  input: unknown,
): Promise<ReviewActionResult> {
  try {
    await requireRole("teacher");
    const parsed = overrideBatchSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid override payload",
      };
    }

    const result = await saveOverrides({
      gradeId: parsed.data.gradeId,
      overrides: parsed.data.overrides,
      actor: "teacher",
    });

    revalidatePath("/teacher", "layout");
    revalidatePath("/student", "layout");

    return {
      ok: true,
      message:
        result.saved === 0
          ? "No changes to save."
          : `Saved ${result.saved} override${result.saved === 1 ? "" : "s"}. Effective total is now ${result.totalPoints}.`,
      submissionId: result.submissionId,
      saved: result.saved,
    };
  } catch (error) {
    return { ok: false, error: messageFromError(error) };
  }
}

export async function releaseGradeAction(
  input: unknown,
): Promise<ReviewActionResult> {
  try {
    await requireRole("teacher");
    const parsed = releaseSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Invalid release request" };
    }

    const result = await releaseGrade({
      gradeId: parsed.data.gradeId,
      actor: "teacher",
    });

    revalidatePath("/teacher", "layout");
    revalidatePath("/student", "layout");

    return {
      ok: true,
      message: result.alreadyReleased
        ? "Feedback was already released."
        : "Feedback released to the student.",
      submissionId: result.submissionId,
      saved: 1,
    };
  } catch (error) {
    return { ok: false, error: messageFromError(error) };
  }
}
