"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { saveRubric } from "@/lib/db/repos/rubrics";
import { messageFromError } from "@/lib/errors";
import { rubricDraftSchema } from "@/lib/validation";

export type SaveRubricActionResult =
  | { ok: true; version: number; createdNewVersion: boolean }
  | { ok: false; error: string };

export async function saveRubricAction(
  input: unknown,
): Promise<SaveRubricActionResult> {
  try {
    await requireRole("teacher");
    const parsed = rubricDraftSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return {
        ok: false,
        error: first ? `${first.path.join(".")}: ${first.message}` : "Invalid rubric",
      };
    }

    const result = await saveRubric(
      parsed.data.assignmentId,
      parsed.data.criteria,
      "teacher",
    );

    revalidatePath(`/teacher/assignments/${parsed.data.assignmentId}/rubric`);
    revalidatePath(`/teacher/assignments/${parsed.data.assignmentId}/submissions`);
    revalidatePath("/teacher");
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: messageFromError(error) };
  }
}
