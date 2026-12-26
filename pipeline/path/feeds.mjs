// Worker-thread runner for filling per-series reminder caches and reading round starts in parallel.
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { cachedSeries, readRoundStarts } from "../reminders/io.mjs";

if (!isMainThread && workerData?.role === "team-paths-feed-worker") {
  parentPort.on("message", async (job) => {
    try {
      if (job.kind === "cache") {
        await cachedSeries(job.cacheDir, job.dir, job.sr);
        parentPort.postMessage({ ok: true, seriesId: job.seriesId });
      } else if (job.kind === "starts") {
        const rounds = await readRoundStarts(job.feedPath, new Set(job.wanted));
        parentPort.postMessage({ ok: true, seriesId: job.seriesId, rounds });
      } else {
        throw new Error(`unknown feed worker job kind: ${job.kind}`);
      }
    } catch (err) {
      parentPort.postMessage({ ok: false, seriesId: job.seriesId, error: String(err?.stack ?? err) });
    }
  });
}

/**
 * Runs feed jobs in at most `maxJobs` worker threads (never more than `availableParallelism() - 1`, at least 1).
 * Any worker failure rejects with an error naming the failed series id and terminates all workers.
 */
export async function runFeedJobs(jobs, maxJobs, onDone) {
  if (!jobs.length) return;
  const cpuCap = Math.max(1, availableParallelism() - 1);
  const size = Math.max(1, Math.min(maxJobs, jobs.length, cpuCap));
  const workers = [];
  let next = 0;
  let failed = null;

  const stopAll = () => {
    for (const w of workers) w.terminate().catch(() => {});
  };

  try {
    await Promise.all(
      Array.from({ length: size }, () => {
        const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { role: "team-paths-feed-worker" } });
        workers.push(worker);
        return new Promise((resolve, reject) => {
          let current = null;
          let settled = false;
          const finish = (err) => {
            if (settled) return;
            settled = true;
            if (err) {
              failed = failed ?? err;
              stopAll();
              reject(err);
            } else {
              worker.terminate().catch(() => {});
              resolve();
            }
          };
          const feed = () => {
            if (failed) return finish();
            if (next >= jobs.length) return finish();
            current = jobs[next++];
            worker.postMessage(current);
          };
          worker.on("message", async (m) => {
            if (failed) return finish();
            if (!m.ok) return finish(new Error(`series ${m.seriesId}: ${m.error}`));
            try {
              if (onDone) await onDone(m);
              feed();
            } catch (err) {
              finish(err);
            }
          });
          worker.on("error", (err) => {
            const sid = current?.seriesId ?? "unknown";
            finish(new Error(`series ${sid}: ${err?.message ?? err}`));
          });
          worker.on("exit", (code) => {
            if (!settled && code !== 0) {
              const sid = current?.seriesId ?? "unknown";
              finish(new Error(`series ${sid}: worker exited with code ${code}`));
            }
          });
          feed();
        });
      }),
    );
  } finally {
    stopAll();
  }
}
