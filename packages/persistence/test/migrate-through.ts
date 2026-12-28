import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { onTestFinished } from "vitest";
import journal from "../drizzle/meta/_journal.json" with { type: "json" };

export const MIGRATIONS = join(import.meta.dirname, "../drizzle");

/** Brings a database up to `tag` and no further, as an older release left it. */
export async function migrateThrough(
  db: PgliteDatabase,
  tag: string,
): Promise<void> {
  const last = journal.entries.findIndex((entry) => entry.tag === tag);
  if (last < 0) {
    throw new Error(`Unknown migration ${tag}`);
  }
  const directory = await mkdtemp(join(tmpdir(), "migrate-through-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  await cp(MIGRATIONS, directory, { recursive: true });
  const entries = journal.entries.slice(0, last + 1);
  const path = join(directory, "meta", "_journal.json");
  await writeFile(path, JSON.stringify({ ...journal, entries }));
  await migrate(db, { migrationsFolder: directory });
}
