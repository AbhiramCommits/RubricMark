"use client";

import { useActionState, useState } from "react";
import { countWords } from "@/lib/format";
import { submitWorkAction, type SubmitState } from "./actions";

const initialSubmitState: SubmitState = { error: null };

/**
 * Saves the work, then loads the feedback page. This runs here and not in an
 * effect because saving also re-renders the page as "Already submitted", which
 * removes the form, and an effect inside it might never run.
 */
async function submitAndOpenFeedback(
  previous: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const result = await submitWorkAction(previous, formData);
  if (result.next) window.location.assign(result.next);
  return result;
}

export function StudentSubmitForm({
  assignmentId,
  minWords,
}: {
  assignmentId: string;
  minWords: number;
}) {
  const [state, formAction, pending] = useActionState<SubmitState, FormData>(
    submitAndOpenFeedback,
    initialSubmitState,
  );
  const busy = pending || Boolean(state.next);

  const [body, setBody] = useState("");
  const words = countWords(body);
  const tooLong = body.length > 20000;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <label className="block text-sm font-medium">
        Your submission
        <textarea
          name="body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={18}
          maxLength={20000}
          required
          placeholder="Paste or write your essay here. Feedback will quote your own sentences."
          className="mt-2 w-full rounded-md border border-line bg-surface px-4 py-3 font-serif text-[15px] leading-7"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <p>
          {words} words · {body.length} / 20000 characters
          {minWords > 0 && words < minWords ? (
            <span className="ml-2 text-warn">
              Below the suggested {minWords}-word minimum.
            </span>
          ) : null}
        </p>
        <p>One submission per assignment. You cannot edit after submitting.</p>
      </div>

      {state.error ? (
        <p role="alert" className="rounded border border-danger/30 bg-red-50 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy || body.trim().length === 0 || tooLong}
        className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Submitting…" : "Submit work"}
      </button>
    </form>
  );
}
