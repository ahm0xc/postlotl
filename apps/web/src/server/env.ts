import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config } from "dotenv";
import { z } from "zod";

const isProduction = process.env.NODE_ENV === "production";
const appDir = isProduction ? process.cwd() : fileURLToPath(new URL("../../", import.meta.url));

if (!isProduction) {
  config({ path: join(appDir, ".env"), quiet: true });
}

export const EnvSchema = z.object({
  NODE_ENV: z.string().optional(),
  DATA_DIR: z.string().min(1).default("./data"),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  TRACKER_SCRIPT_URL: z.url().optional(),
  INGEST_URL: z.url().optional(),
});

const parsedEnv = EnvSchema.parse(process.env);
const dataDir = resolve(appDir, parsedEnv.DATA_DIR);

export const env = {
  ...parsedEnv,
  DATA_DIR: dataDir,
  SQLITE_PATH: join(dataDir, "postlotl.sqlite"),
  DUCKDB_PATH: join(dataDir, "events.duckdb"),
};
