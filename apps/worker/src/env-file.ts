import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Logger } from "logging";

const ENV_FILE = ".env";
const WORKSPACE_MARKER = "pnpm-workspace.yaml";

/** The nearest ancestor holding the workspace marker, else `start` itself. */
function findWorkspaceRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, WORKSPACE_MARKER))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return resolve(start);
    }
    dir = parent;
  }
}

/**
 * Loads the working directory's `.env`, then the workspace root's. Node keeps
 * a variable that is already set, so the shell wins, then the nearer file.
 * Returns each file that is there and could not be read.
 */
export function loadEnvFiles(cwd: string): string[] {
  const files = new Set([
    join(resolve(cwd), ENV_FILE),
    join(findWorkspaceRoot(cwd), ENV_FILE),
  ]);

  const unread: string[] = [];
  for (const file of files) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Node calls a file it may not open missing too, so its error cannot tell.
      if (existsSync(file)) {
        unread.push(file);
      }
    }
  }
  return unread;
}

/** Without this, boot ends on a missing variable that the file does set. */
export function warnUnreadEnvFiles(
  files: readonly string[],
  log: Logger,
): void {
  for (const file of files) {
    log.warn(`${file} exists but could not be read, so nothing in it is set`);
  }
}
