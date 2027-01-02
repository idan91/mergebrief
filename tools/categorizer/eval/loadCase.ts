import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { z } from "zod/v4";
import { TicketTrackers } from "types/trackers";
import type { Mutable, Result } from "types/utils";
import {
  ContextProviderTypes,
  type ContextSnippet,
  type FetchedPr,
  type PrimaryTicketOutcome,
} from "brief-core";
import type { Brief, CommitRange } from "brief-core/types";
import type { CustomRiskAttributeInput, RepoContext } from "brief-core";
import {
  findDuplicateId,
  isScoredProperty,
  type EvalProperty,
} from "./properties";

/**
 * Each `cases/<id>/` dir carries a fully cached `fixture.json`, or a large
 * case's `fixture.json.gz` (no GitHub at eval time), and an `expected.ts`
 * exporting the case's property checklist. The fixture is Zod-validated, it
 * crosses a file boundary and gets hand-edited.
 */

const FIXTURE_FILE = "fixture.json";

const PrFileSchema = z.object({
  path: z.string(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
});

export const FixtureSchema = z.object({
  pr: z.object({
    locator: z.object({
      owner: z.string(),
      repo: z.string(),
      number: z.number().int().positive(),
    }),
    meta: z.object({
      title: z.string(),
      body: z.string(),
      url: z.string(),
      sha: z.string(),
      baseSha: z.string(),
      commitCount: z.number().int().positive(),
      files: z.array(PrFileSchema),
    }),
    diff: z.string().min(1),
    links: z.array(z.object({ url: z.string(), content: z.string() })),
    /** The primary ticket, injected as read; `key`/`tracker`/`title`/`header` default to a bare GitHub-shaped ticket. */
    primaryTicket: z
      .object({
        url: z.string(),
        key: z.string().default(""),
        tracker: z.enum(TicketTrackers).default(TicketTrackers.GITHUB),
        title: z.string().default(""),
        header: z.string().default(""),
        content: z.string(),
      })
      .optional(),
  }),
  commitRange: z.object({
    base: z.string(),
    head: z.string(),
    commitCount: z.number().int().positive(),
  }),
  /** Optional PARSED repo-config shape, embedded directly: the harness skips
   * the `.mergebrief/` file parsers so the fixture snapshots exactly what the
   * generation received. */
  repoContext: z
    .object({
      instructions: z
        .object({
          path: z.string(),
          blobSha: z.string(),
          content: z.string(),
        })
        .optional(),
      customAttributes: z.array(
        z.object({
          name: z.string(),
          criteria: z.string(),
          implication: z.string().optional(),
          paths: z.array(z.string()).optional(),
        }),
      ),
    })
    .optional(),
  /** The default branch's `.gitattributes` text when the PR merged. */
  gitAttributes: z.string().optional(),
});

export interface EvalFixture {
  pr: FetchedPr;
  commitRange: CommitRange;
  repoContext?: RepoContext;
  gitAttributes?: string;
}

export interface EvalCase {
  id: string;
  dir: string;
  fixture: EvalFixture;
  properties: EvalProperty[];
}

/** `onlyCase` filters to one id; naming a case that doesn't exist errors. */
export async function loadCases(
  casesDir: string,
  onlyCase?: string,
): Promise<Result<EvalCase[], string>> {
  if (!existsSync(casesDir)) {
    return { ok: false, error: `cases directory not found: ${casesDir}` };
  }
  return loadCaseDirs(casesDir, onlyCase, "case", loadOne);
}

/** Every case directory in name order; `caseNoun` names the kind of case in the error. */
export async function loadCaseDirs<LoadedCase>(
  casesDir: string,
  onlyCase: string | undefined,
  caseNoun: string,
  loadCaseDir: (id: string, dir: string) => Promise<Result<LoadedCase, string>>,
): Promise<Result<LoadedCase[], string>> {
  const ids = readdirSync(casesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted((a, b) => a.localeCompare(b));
  const selected =
    onlyCase === undefined ? ids : ids.filter((id) => id === onlyCase);
  if (onlyCase !== undefined && selected.length === 0) {
    return {
      ok: false,
      error: `unknown ${caseNoun} "${onlyCase}" — available: ${ids.join(", ") || "(none)"}`,
    };
  }
  const cases: LoadedCase[] = [];
  for (const id of selected) {
    // oxlint-disable-next-line no-await-in-loop -- sequential: first bad case aborts the load
    const loaded = await loadCaseDir(id, join(casesDir, id));
    if (!loaded.ok) {
      return loaded;
    }
    cases.push(loaded.value);
  }
  return { ok: true, value: cases };
}

async function loadOne(
  id: string,
  dir: string,
): Promise<Result<EvalCase, string>> {
  const raw = readCaseJson(`case "${id}"`, dir, FIXTURE_FILE);
  if (!raw.ok) {
    return raw;
  }
  const parsed = FixtureSchema.safeParse(raw.value);
  if (!parsed.success) {
    return {
      ok: false,
      error: `case "${id}": invalid fixture.json — ${z.prettifyError(parsed.error)}`,
    };
  }
  const expectedPath = join(dir, "expected.ts");
  if (!existsSync(expectedPath)) {
    return { ok: false, error: `case "${id}": missing expected.ts` };
  }
  const module: unknown = await import(pathToFileURL(expectedPath).href);
  const properties = readExport(module, "properties");
  if (
    !Array.isArray(properties) ||
    !properties.every(isScoredProperty<Brief>)
  ) {
    return {
      ok: false,
      error: `case "${id}": expected.ts must export \`properties: EvalProperty[]\``,
    };
  }
  if (properties.length === 0) {
    // An empty checklist would score as vacuously clean forever.
    return {
      ok: false,
      error: `case "${id}": expected.ts exports no properties`,
    };
  }
  // Scoring refuses it too, but only after the runs are paid for.
  const duplicate = findDuplicateId(properties);
  if (duplicate !== undefined) {
    return {
      ok: false,
      error: `case "${id}": duplicate property id "${duplicate}"`,
    };
  }
  const fixture = toEvalFixture(parsed.data);

  return { ok: true, value: { id, dir, fixture, properties } };
}

export function readExport(module: unknown, name: string): unknown {
  return typeof module === "object" && module !== null
    ? Reflect.get(module, name)
    : undefined;
}

/** Zod optionals infer `| undefined`; EvalFixture is exact-optional. */
export function toEvalFixture(
  value: z.infer<typeof FixtureSchema>,
): EvalFixture {
  const repoContext = toRepoContext(value.repoContext);
  const fixture: EvalFixture = {
    pr: toFetchedPr(value.pr),
    commitRange: value.commitRange,
  };

  if (repoContext !== undefined) {
    fixture.repoContext = repoContext;
  }
  if (value.gitAttributes !== undefined) {
    fixture.gitAttributes = value.gitAttributes;
  }

  return fixture;
}

/**
 * A case's one fixture file, plain or as `<fileName>.gz`, parsed as JSON.
 * `caseLabel` opens every error (`case "x"`, `pair case "x"`).
 */
export function readCaseJson(
  caseLabel: string,
  dir: string,
  fileName: string,
): Result<unknown, string> {
  const gzippedName = `${fileName}.gz`;
  const hasPlain = existsSync(join(dir, fileName));
  const hasGzipped = existsSync(join(dir, gzippedName));
  if (hasPlain && hasGzipped) {
    return {
      ok: false,
      error: `${caseLabel}: both ${fileName} and ${gzippedName} present`,
    };
  }
  if (!hasPlain && !hasGzipped) {
    return { ok: false, error: `${caseLabel}: missing ${fileName}` };
  }

  const presentName = hasGzipped ? gzippedName : fileName;
  try {
    const bytes = readFileSync(join(dir, presentName));
    const text = hasGzipped
      ? gunzipSync(bytes).toString("utf8")
      : bytes.toString("utf8");
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: `${caseLabel}: unreadable ${presentName} (${reason})`,
    };
  }
}

/** The fixture's `pr` as the engine takes it: links numbered, the primary stamped as read. */
function toFetchedPr(pr: z.infer<typeof FixtureSchema>["pr"]): FetchedPr {
  const { primaryTicket, ...rest } = pr;
  const fetched: FetchedPr = { ...rest, links: toSnippets(pr.links) };
  if (primaryTicket !== undefined) {
    const outcome: PrimaryTicketOutcome = {
      status: "read",
      snippet: {
        providerId: ContextProviderTypes.URL,
        source: primaryTicket.url,
        text: primaryTicket.content,
        tracker: primaryTicket.tracker,
        key: primaryTicket.key,
        title: primaryTicket.title,
        header: primaryTicket.header,
        foundIn: "description",
      },
    };
    fetched.primaryTicket = outcome;
  }
  return fetched;
}

/** Fixture links stay `{ url, content }`; the harness numbers them the way the fan-out would. */
function toSnippets(
  links: z.infer<typeof FixtureSchema>["pr"]["links"],
): ContextSnippet[] {
  return links.map((link, index) => ({
    id: `ctx-${index + 1}`,
    providerId: ContextProviderTypes.URL,
    source: link.url,
    text: link.content,
  }));
}

type FixtureRepoContext = NonNullable<
  z.infer<typeof FixtureSchema>["repoContext"]
>;
type FixtureCustomAttribute = FixtureRepoContext["customAttributes"][number];

/** Zod optionals infer `| undefined`; RepoContext's fields are exact-optional,
 * so each optional field is assigned only when the fixture carries it. */
function toRepoContext(
  raw: z.infer<typeof FixtureSchema>["repoContext"],
): RepoContext | undefined {
  if (raw === undefined) {
    return undefined;
  }

  const context: Mutable<RepoContext> = {
    customAttributes: raw.customAttributes.map(shapeCustomAttribute),
  };

  if (raw.instructions !== undefined) {
    context.instructions = raw.instructions;
  }

  return context;
}

function shapeCustomAttribute(
  attr: FixtureCustomAttribute,
): CustomRiskAttributeInput {
  const attribute: Mutable<CustomRiskAttributeInput> = {
    name: attr.name,
    criteria: attr.criteria,
  };

  if (attr.implication !== undefined) {
    attribute.implication = attr.implication;
  }
  if (attr.paths !== undefined) {
    attribute.paths = attr.paths;
  }

  return attribute;
}
