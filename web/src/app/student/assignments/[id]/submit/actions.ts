"use server";

import { revalidatePath } from "next/cache";
import { requireRole, requireStudentId } from "@/lib/auth";
import { getAssignment } from "@/lib/db/repos/assignments";
import { getStudent } from "@/lib/db/repos/students";
import {
  createSubmission,
  DuplicateSubmissionError,
  getSubmission,
} from "@/lib/db/repos/submissions";
import { messageFromError } from "@/lib/errors";
import { submissionInputSchema } from "@/lib/validation";

export type SubmitState = {
  error: string | null;
  /** Where to go once the work is saved. */
  next?: string;
};

export async function submitWorkAction(
  _previous: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  let assignmentId = "";

  try {
    const session = await requireRole("student");
    const studentId = requireStudentId(session);

    const parsed = submissionInputSchema.safeParse({
      assignmentId: String(formData.get("assignmentId") ?? ""),
      body: String(formData.get("body") ?? ""),
    });

    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid submission." };
    }

    assignmentId = parsed.data.assignmentId;
    const assignment = await getAssignment(assignmentId);
    if (!assignment) {
      return { error: "That assignment does not exist." };
    }

    const student = await getStudent(studentId);
    if (!student || student.course_id !== assignment.course_id) {
      return { error: "You are not enrolled in this course." };
    }

    const existing = await getSubmission(assignmentId, studentId);
    if (existing) {
      return { error: "You have already submitted work for this assignment." };
    }

    await createSubmission({
      assignmentId,
      studentId,
      body: parsed.data.body,
    });

    revalidatePath("/student");
    revalidatePath(`/student/assignments/${assignmentId}/feedback`);
    revalidatePath(`/teacher/assignments/${assignmentId}/submissions`);
  } catch (error) {
    if (error instanceof DuplicateSubmissionError) {
      return { error: error.message };
    }
    return { error: messageFromError(error) };
  }

  return { error: null, next: `/student/assignments/${assignmentId}/feedback?submitted=1` };
}
