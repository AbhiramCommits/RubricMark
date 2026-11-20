#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import {
  claimJob,
  drainQueue,
  emptyStats,
  makePool,
  pendingJobCount,
  processOne,
  recoverStaleJobs,
  sleep,
} from "./lib/grading-queue.mjs";

loadEnv({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env"),
});
loadEnv();

function readArgs(argv) {
  const options = {
    once: false,
    concurrency: Number(process.env.WORKER_CONCURRENCY ?? 4),
    pollMs: Number(process.env.WORKER_POLL_MS ?? 500),
    runId: null,
    verbose: true,
  };
  for (const arg of argv) {
    if (arg === "--once") options.once = true;
    else if (arg === "--quiet") options.verbose = false;
    else if (arg.startsWith("--concurrency=")) {
      options.concurrency = Math.max(1, Number(arg.split("=")[1]) || 1);
    } else if (arg.startsWith("--poll-ms=")) {
      options.pollMs = Math.max(50, Number(arg.split("=")[1]) || 500);
    } else if (arg.startsWith("--run=")) {
      options.runId = arg.split("=")[1] || null;
    }
  }
  return options;
}

const options = readArgs(process.argv.slice(2));
const pool = makePool(Math.max(4, options.concurrency + 2));

const recovered = await recoverStaleJobs(pool);
if (recovered > 0) {
  console.log(`Recovered ${recovered} stale job(s) from a previous worker.`);
}

if (options.once) {
  const stats = await drainQueue(pool, {
    concurrency: options.concurrency,
    runId: options.runId,
    verbose: options.verbose,
  });
  console.log(
    `Drained queue: ${stats.succeeded} succeeded, ${stats.failed} failed, ` +
      `${stats.retried.size} retried, ${stats.fallback} fallback-tier.`,
  );
  await pool.end();
  process.exitCode = stats.failed > 0 ? 1 : 0;
} else {
  console.log(
    `RubricMark worker ready: concurrency=${options.concurrency}, poll=${options.pollMs}ms` +
      (options.runId ? `, run=${options.runId}` : ""),
  );
  const stats = emptyStats();
  let stopping = false;
  process.on("SIGINT", () => {
    console.log("SIGINT received; finishing current job(s)…");
    stopping = true;
  });
  process.on("SIGTERM", () => {
    stopping = true;
  });

  const loops = Array.from({ length: options.concurrency }, async () => {
    while (!stopping) {
      const job = await claimJob(pool, options.runId);
      if (!job) {
        const pending = await pendingJobCount(pool, options.runId);
        await sleep(pending > 0 ? 100 : options.pollMs);
        continue;
      }
      await processOne(pool, job, stats, options.verbose);
    }
  });

  await Promise.all(loops);
  console.log(
    `Worker stopped: ${stats.succeeded} succeeded, ${stats.failed} failed, ` +
      `${stats.retried.size} retried, ${stats.fallback} fallback-tier.`,
  );
  await pool.end();
}
