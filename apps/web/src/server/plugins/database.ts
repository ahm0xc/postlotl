import { definePlugin } from "nitro";

import { db } from "../db";
import { applySqliteMigrations } from "../db/migrate";
import { env } from "../env";

export default definePlugin(() => {
  if (env.NODE_ENV !== "production") {
    return;
  }

  try {
    const applied = applySqliteMigrations(db);

    if (applied.length > 0) {
      console.info(`[sqlite] applied migrations: ${applied.join(", ")}`);
    }
  } catch (error) {
    console.error("[sqlite] migration failed, refusing to start:", error);
    process.exit(1);
  }
});
