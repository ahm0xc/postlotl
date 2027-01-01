import { db } from "../db";
import { closeDuckDb, getDuckDb } from "./client";
import { createSpoolDrain, type SpoolDrainResult } from "./spool-drain";

const BATCH_SIZE = 5000;
const INTERVAL_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const SHUTDOWN_FLUSH_MS = 5000;

type DrainLoop = {
  stopped: boolean;
  timer?: NodeJS.Timeout;
};

export type DrainStatus = {
  consecutiveFailures: number;
  lastSuccessAt: number | null;
  lastError: string | null;
};

type DrainGlobals = {
  lock: Promise<unknown>;
  loop?: DrainLoop;
  status: DrainStatus;
  shutdown?: Promise<void>;
};

const globalForDrain = globalThis as typeof globalThis & { postlotlSpoolDrain?: DrainGlobals };

const state = (globalForDrain.postlotlSpoolDrain ??= {
  lock: Promise.resolve(),
  status: { consecutiveFailures: 0, lastSuccessAt: null, lastError: null },
});

let drainBatch: Promise<() => Promise<SpoolDrainResult>> | undefined;

const withDrainLock = <T>(task: () => Promise<T>): Promise<T> => {
  const run = state.lock.then(task, task);
  state.lock = run.catch(() => undefined);
  return run;
};

const getDrainBatch = () => {
  drainBatch ??= getDuckDb()
    .then(({ writer }) =>
      createSpoolDrain({ sqlite: db.$client, duckdb: writer, batchSize: BATCH_SIZE }),
    )
    .catch((error: unknown) => {
      drainBatch = undefined;
      throw error;
    });

  return drainBatch;
};

export const drainSpoolOnce = (): Promise<SpoolDrainResult> =>
  withDrainLock(async () => {
    try {
      const result = await (await getDrainBatch())();
      state.status.consecutiveFailures = 0;
      state.status.lastSuccessAt = Date.now();
      state.status.lastError = null;
      return result;
    } catch (error) {
      state.status.consecutiveFailures++;
      state.status.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    }
  });

export const getDrainStatus = (): DrainStatus => ({ ...state.status });

const stopLoop = (): void => {
  if (state.loop) {
    state.loop.stopped = true;
    clearTimeout(state.loop.timer);
    state.loop = undefined;
  }
};

export const startSpoolDrain = (): void => {
  stopLoop();

  const loop: DrainLoop = { stopped: false };
  state.loop = loop;
  state.shutdown = undefined;

  const schedule = (delay: number) => {
    if (!loop.stopped) {
      loop.timer = setTimeout(tick, delay);
      loop.timer.unref();
    }
  };

  const tick = async () => {
    try {
      const result = await drainSpoolOnce();
      schedule(result.read >= BATCH_SIZE ? 0 : INTERVAL_MS);
    } catch (error) {
      console.error("[spool-drain] drain failed:", error);
      const backoff = INTERVAL_MS * 2 ** Math.min(state.status.consecutiveFailures, 5);
      schedule(Math.min(backoff, MAX_BACKOFF_MS));
    }
  };

  schedule(0);
};

const flushAndClose = async (): Promise<void> => {
  stopLoop();
  const deadline = Date.now() + SHUTDOWN_FLUSH_MS;

  try {
    while (Date.now() < deadline) {
      const result = await drainSpoolOnce();

      if (result.read < BATCH_SIZE) {
        break;
      }
    }
  } catch (error) {
    console.error("[spool-drain] final flush failed:", error);
  }

  await withDrainLock(async () => {
    drainBatch = undefined;
    await closeDuckDb();
  });
};

export const shutdownSpoolDrain = (): Promise<void> => {
  state.shutdown ??= flushAndClose();
  return state.shutdown;
};
