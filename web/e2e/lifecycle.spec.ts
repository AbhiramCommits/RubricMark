import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const ASSIGNMENT_ID = "22222222-2222-4222-8222-222222222221";
const ESSAY = `A four-day school week should be adopted because it improves attendance, protects teacher planning time, and gives families a predictable schedule. The school board should approve a one-year pilot and publish attendance and cost data before making the change permanent.

First, a shorter week can improve attendance. A district in Colorado reported that chronic absenteeism fell by 11 percent after it moved to a four-day schedule, according to a 2023 state review. That matters here because our own district data shows that Friday absences are the highest of any day.

Second, the change gives teachers a dedicated block for planning and intervention. Research on teacher workload found that common planning time is one of the strongest predictors of retention. Our teachers currently lose that time to coverage duties, so a four-day week would let the district schedule tutoring on the fifth day without pulling teachers out of class.

Opponents worry that working families will struggle to find childcare. That concern is real, but it can be addressed. The district can partner with the city to run a low-cost enrichment program on the fifth day, and projected transportation savings of roughly $180,000 per year can fund it.

In conclusion, a one-year pilot with published attendance and cost data would let the board judge the policy on evidence rather than fear. The district should approve the pilot and report results before adopting the schedule permanently.`;

function runWorker(): string {
  const webRoot = path.resolve(__dirname, "..");
  const result = spawnSync(
    process.execPath,
    ["scripts/worker.mjs", "--once", "--concurrency=2"],
    {
      cwd: webRoot,
      env: {
        ...process.env,
        DATABASE_URL:
          process.env.DATABASE_URL ??
          "postgres://postgres:postgres@localhost:5433/rubricmark",
        GRADER_URL: "http://127.0.0.1:8100",
        PROMPT_VERSION: "v1",
      },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `worker exited ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }
  return result.stdout ?? "";
}

test("teacher authors a rubric, student submits, worker grades, teacher overrides and releases, student reads feedback, audit shows the trail", async ({
  page,
}) => {
  // Teacher authors (and saves) the rubric.
  await page.goto("/api/dev/session?role=teacher&next=/teacher");
  await page.goto(`/teacher/assignments/${ASSIGNMENT_ID}/rubric`);
  await expect(page.getByRole("heading", { name: /Rubric v1/ })).toBeVisible();
  await page.getByLabel("Name").first().fill("Thesis & Claim");
  await page.getByRole("button", { name: "Save rubric" }).click();
  await expect(page.getByRole("status")).toContainText("Rubric v1 saved");

  // Student submits free-text work.
  await page.goto("/api/dev/session?role=student&next=/student");
  await page.goto(`/student/assignments/${ASSIGNMENT_ID}/submit`);
  await page.getByLabel("Your submission").fill(ESSAY);
  await page.getByRole("button", { name: "Submit work" }).click();
  await expect(page).toHaveURL(/\/feedback/);
  await expect(page.getByText("Your work is in review")).toBeVisible();

  // Teacher starts a fallback-tier batch; the real worker drains the queue.
  await page.goto("/api/dev/session?role=teacher&next=/teacher");
  await page.goto(`/teacher/assignments/${ASSIGNMENT_ID}/submissions`);
  await page.getByLabel("Tier").selectOption("fallback");
  await page.getByRole("button", { name: "Start AI grading" }).click();
  await expect(page.getByText(/Run (queued|running)/)).toBeVisible();
  const workerOutput = runWorker();
  expect(workerOutput).toContain("Drained queue");
  await page.reload();
  await expect(page.getByRole("link", { name: /Review/ }).first()).toBeVisible();

  // Review: cited spans, metadata, and audit trail.
  await page.getByRole("link", { name: /Review/ }).first().click();
  await expect(page.getByRole("heading", { name: "Amara Okafor" })).toBeVisible();
  const reviewUrl = page.url();
  expect(await page.locator("mark").count()).toBeGreaterThan(0);
  await expect(page.getByText("AI score recorded").first()).toBeVisible();
  await expect(page.getByText("fallback-rubric-v1").first()).toBeVisible();
  await expect(page.getByText("Prompt: v1")).toBeVisible();

  // Override one criterion with a note.
  const pointsInput = page.getByLabel("Teacher points").last();
  const current = await pointsInput.inputValue();
  const next = current === "4" ? "2" : "4";
  await pointsInput.fill(next);
  await page.getByLabel("Note (optional)").last().fill(
    "Teacher override: the last criterion deserves a different score.",
  );
  await page.getByRole("button", { name: "Save overrides" }).click();
  await expect(page).toHaveURL(/saved=overrides/);
  await expect(page.getByRole("status")).toContainText("Overrides saved");
  await expect(page.getByText("Override:").first()).toBeVisible();

  // Release feedback.
  await page.getByRole("button", { name: "Release feedback to student" }).click();
  await expect(page).toHaveURL(/released=1/);
  await expect(page.getByRole("status")).toContainText(
    "Feedback released to the student",
  );
  await expect(page.getByText("Feedback released to student").first()).toBeVisible();

  // Student sees criterion feedback, highlights, teacher note, and updated score.
  await page.goto("/api/dev/session?role=student&next=/student");
  await page.goto(`/student/assignments/${ASSIGNMENT_ID}/feedback`);
  await expect(page.getByText("Teacher note:").first()).toBeVisible();
  await expect(page.getByText(/\/ 16 points/).first()).toBeVisible();
  expect(await page.locator("mark").count()).toBeGreaterThan(0);

  // Audit trail still names the override and the release.
  await page.goto("/api/dev/session?role=teacher&next=/teacher");
  await page.goto(reviewUrl);
  await expect(page.getByText("Override:").first()).toBeVisible();
  await expect(page.getByText("Feedback released to student").first()).toBeVisible();
});
