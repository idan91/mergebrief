// Phase 1: sort the directory into artifact families.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ANY_BRIEF_SUFFIX,
  BRIEF_FILE,
  COMPARISON_FILE,
  DELTA_FILE,
  NARRATIVE_FILE,
  REVCHANGES_FILE,
} from "../consts";
import { BriefMetaSchema } from "../schemas";
import type { CollectedFiles, IngestRun, ParsedBriefFile } from "../types";
import { throwFileError } from "../utils";

async function readParsedBody(
  dir: string,
  name: string,
): Promise<{ body: string; json: unknown }> {
  const body = await readFile(join(dir, name), "utf8");
  try {
    return { body, json: JSON.parse(body) };
  } catch {
    return throwFileError(name, "not valid JSON");
  }
}

async function readBrief(dir: string, name: string): Promise<ParsedBriefFile> {
  const { body, json } = await readParsedBody(dir, name);
  const meta = BriefMetaSchema.safeParse(json);
  if (!meta.success) {
    return throwFileError(name, "brief body missing its metadata slice");
  }
  return { name, body, meta: meta.data };
}

export async function collectArtifactFiles(
  run: IngestRun,
  names: readonly string[],
): Promise<CollectedFiles> {
  const briefFiles: ParsedBriefFile[] = [];
  const narrativeNames: string[] = [];
  const comparisonNames: string[] = [];
  const revchangesNames: string[] = [];
  const deltaNames: string[] = [];

  for (const name of names) {
    if (BRIEF_FILE.test(name)) {
      briefFiles.push(await readBrief(run.dir, name));
    } else if (NARRATIVE_FILE.test(name)) {
      narrativeNames.push(name);
    } else if (COMPARISON_FILE.test(name)) {
      comparisonNames.push(name);
    } else if (REVCHANGES_FILE.test(name)) {
      revchangesNames.push(name);
    } else if (DELTA_FILE.test(name)) {
      deltaNames.push(name);
    } else if (ANY_BRIEF_SUFFIX.test(name)) {
      run.unmapped.push(name);
    } else {
      run.skipped.push(name);
    }
  }

  return {
    briefFiles,
    narrativeNames,
    comparisonNames,
    revchangesNames,
    deltaNames,
  };
}
