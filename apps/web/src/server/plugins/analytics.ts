import { definePlugin } from "nitro";

import { shutdownSpoolDrain, startSpoolDrain } from "../duckdb/drain-loop";

const globalForSignals = globalThis as typeof globalThis & { postlotlShutdownSignals?: true };

const handleShutdownSignal = async (signal: NodeJS.Signals) => {
  await shutdownSpoolDrain();

  if (process.listenerCount(signal) <= 1) {
    process.exit(0);
  }
};

export default definePlugin((nitroApp) => {
  startSpoolDrain();
  nitroApp.hooks.hook("close", shutdownSpoolDrain);

  if (!globalForSignals.postlotlShutdownSignals) {
    globalForSignals.postlotlShutdownSignals = true;
    process.on("SIGTERM", handleShutdownSignal);
    process.on("SIGINT", handleShutdownSignal);
  }
});
