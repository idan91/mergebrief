// Builds the migrated-PGlite snapshot before any worker starts. Without it the
// first test migrates on a cold cache inside its timed hook whenever no other
// suite on the machine has built the snapshot yet.
import { warmPgliteSnapshot } from "persistence/testing";

export async function setup(): Promise<void> {
  await warmPgliteSnapshot();
}
