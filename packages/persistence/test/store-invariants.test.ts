// Write-path rules every store keeps, read from the source: who reaches
// graphile's queue, who may change audit rows, how `generation.updated_at`
// and `pull_request.row_version` move, and which factories trace their calls.
// `src/testing/` is the harness that stubs graphile's schema, so it is skipped.
import { generateDrizzleJson } from "drizzle-kit/api";
import {
  forEachChild,
  isArrowFunction,
  isBinaryExpression,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isTemplateLiteralToken,
  isVariableDeclaration,
  SyntaxKind,
  type CallExpression,
  type Expression,
  type Node,
  type ObjectLiteralExpression,
} from "typescript";
import { describe, expect, it } from "vitest";
import { generation } from "../src/schema";
import {
  collectSites,
  formatSite,
  listSourceFiles,
  readFunctionName,
  type SourceSite,
} from "./source-sites";

const HARNESS_DIR = "testing/";

const QUEUE_FILE = "stores/queue.ts";
const QUEUE_SCHEMA = "graphile_worker.";
const QUEUE_TOUCHES = ["graphile_worker.add_job", "graphile_worker.jobs"];

const AUDIT_SWEEP = "stores/purge.ts sweepAuditLog";
const AUDIT_UPDATE_SQL = /\bupdate\s+audit_log\b/i;
const AUDIT_DELETE_SQL = /\bdelete\s+from\s+audit_log\b/i;

const GENERATION_FILE = "stores/generation.ts";
const GENERATION_WRITE_SITES_FLOOR = 8;
const UPDATED_AT_WRITES_FLOOR = 5;
const WRITE_TIME_STAMP = "stampWriteTime()";
const DATABASE_CLOCK = "clock_timestamp()";

const ROW_VERSION_BUMP = "buildNextRowVersion()";
const PULL_REQUEST_WRITE_SITES_FLOOR = 9;

const HANDLE_TYPE = "AppDatabase";
const TRACE_CALL = "traceStore";
const HANDLE_FACTORIES_FLOOR = 14;

/** Every node `matches` accepts in the shipped sources. */
function collectShippedSites(matches: (node: Node) => boolean): SourceSite[] {
  return collectSites(matches, listShippedFiles());
}

function listShippedFiles(): string[] {
  return listSourceFiles().filter((name) => !name.startsWith(HARNESS_DIR));
}

/** The text of a string or template literal piece; comments never reach here. */
function readLiteralText(node: Node): string | undefined {
  if (isStringLiteral(node) || isTemplateLiteralToken(node)) {
    return node.text;
  }
  return undefined;
}

function matchesLiteral(pattern: RegExp): (node: Node) => boolean {
  return (node) => pattern.test(readLiteralText(node) ?? "");
}

/** `<anything>.<method>(<table>, ...)`, the drizzle builder entry. */
function isTableCall(node: Node, method: string, table: string): boolean {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) {
    return false;
  }
  const [target] = node.arguments;
  const namesTable = target !== undefined && isIdentifier(target);
  return (
    node.expression.name.text === method && namesTable && target.text === table
  );
}

function matchesTableCall(
  method: string,
  table: string,
): (node: Node) => boolean {
  return (node) => isTableCall(node, method, table);
}

function matchesAny(
  ...predicates: readonly ((node: Node) => boolean)[]
): (node: Node) => boolean {
  return (node) => predicates.some((predicate) => predicate(node));
}

function isMethodCall(node: Node, method: string): node is CallExpression {
  return (
    isCallExpression(node) &&
    isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === method
  );
}

function isFunctionLike(node: Node): boolean {
  return (
    isFunctionDeclaration(node) ||
    isMethodDeclaration(node) ||
    isArrowFunction(node) ||
    isFunctionExpression(node)
  );
}

function findObjectDeclaration(
  root: Node,
  name: string,
): ObjectLiteralExpression | undefined {
  let found: ObjectLiteralExpression | undefined;

  function visit(node: Node): void {
    const declares =
      isVariableDeclaration(node) &&
      node.name.getText() === name &&
      node.initializer !== undefined &&
      isObjectLiteralExpression(node.initializer);
    if (declares) {
      found = node.initializer;
    }
    if (found === undefined) {
      forEachChild(node, visit);
    }
  }
  visit(root);

  return found;
}

/** An object literal, or the literal a variable in an enclosing function holds. */
function resolveObject(
  expression: Expression,
): ObjectLiteralExpression | undefined {
  if (isObjectLiteralExpression(expression)) {
    return expression;
  }
  if (!isIdentifier(expression)) {
    return undefined;
  }
  let scope: Node | undefined = expression.parent;
  while (scope !== undefined) {
    const declared = isFunctionLike(scope)
      ? findObjectDeclaration(scope, expression.text)
      : undefined;
    if (declared !== undefined) {
      return declared;
    }
    scope = scope.parent;
  }
  return undefined;
}

function readPropertyValue(
  object: ObjectLiteralExpression,
  name: string,
): Expression | undefined {
  for (const property of object.properties) {
    if (property.name?.getText() !== name) {
      continue;
    }
    if (isPropertyAssignment(property)) {
      return property.initializer;
    }
    if (isShorthandPropertyAssignment(property)) {
      return property.name;
    }
  }
  return undefined;
}

function bumpsRowVersion(set: Expression | undefined): boolean {
  const object = set === undefined ? undefined : resolveObject(set);
  const bump =
    object === undefined ? undefined : readPropertyValue(object, "rowVersion");
  return bump?.getText() === ROW_VERSION_BUMP;
}

/** The `.set(...)` argument chained on `.update(pullRequest)`. */
function readUpdateSet(update: Node): Expression | undefined {
  const chained = update.parent.parent;
  if (!isMethodCall(chained, "set")) {
    return undefined;
  }
  return chained.arguments[0];
}

/** Each `onConflictDoUpdate` set in the function holding `.insert(pullRequest)`. */
function readUpsertSets(insert: Node): (Expression | undefined)[] {
  let holder: Node = insert;
  while (!isFunctionLike(holder)) {
    holder = holder.parent;
  }
  const sets: (Expression | undefined)[] = [];

  function visit(node: Node): void {
    if (isMethodCall(node, "onConflictDoUpdate")) {
      const [config] = node.arguments;
      const object = config === undefined ? undefined : resolveObject(config);
      sets.push(
        object === undefined ? undefined : readPropertyValue(object, "set"),
      );
    }
    forEachChild(node, visit);
  }
  visit(holder);

  return sets;
}

/** `updatedAt: x` or `<target>.updatedAt = x`, with `x`. */
function readUpdatedAtWrite(node: Node): Expression | undefined {
  if (isPropertyAssignment(node) && node.name.getText() === "updatedAt") {
    return node.initializer;
  }
  const assigns =
    isBinaryExpression(node) &&
    node.operatorToken.kind === SyntaxKind.EqualsToken &&
    isPropertyAccessExpression(node.left) &&
    node.left.name.text === "updatedAt";
  return assigns ? node.right : undefined;
}

function isUpdatedAtWrite(node: Node): boolean {
  const value = readUpdatedAtWrite(node);
  return value !== undefined && !isPropertyAccessExpression(value);
}

function isHandleFactory(node: Node): boolean {
  if (!isFunctionDeclaration(node)) {
    return false;
  }
  const exported = node.modifiers?.some(
    (modifier) => modifier.kind === SyntaxKind.ExportKeyword,
  );
  const named = node.name?.text.startsWith("create") === true;
  const takesHandle = node.parameters[0]?.type?.getText() === HANDLE_TYPE;
  return exported === true && named && takesHandle;
}

function callsTraceStore(root: Node): boolean {
  let calls = false;

  function visit(node: Node): void {
    const isTrace =
      isCallExpression(node) &&
      isIdentifier(node.expression) &&
      node.expression.text === TRACE_CALL;
    calls ||= isTrace;
    forEachChild(node, visit);
  }
  visit(root);

  return calls;
}

function namesQueueSchema(node: Node): boolean {
  return readLiteralText(node)?.includes(QUEUE_SCHEMA) === true;
}

function isWriteTimeStamp(node: Node): boolean {
  return readFunctionName(node) === "stampWriteTime";
}

const isAuditUpdate = matchesAny(
  matchesTableCall("update", "auditLog"),
  matchesLiteral(AUDIT_UPDATE_SQL),
);
const isAuditDelete = matchesAny(
  matchesTableCall("delete", "auditLog"),
  matchesLiteral(AUDIT_DELETE_SQL),
);
const isGenerationWrite = matchesAny(
  matchesTableCall("update", "generation"),
  matchesTableCall("insert", "generation"),
);
const isPullRequestUpdate = matchesTableCall("update", "pullRequest");
const isPullRequestInsert = matchesTableCall("insert", "pullRequest");

describe("graphile queue access", () => {
  it("only the queue store names graphile's schema", () => {
    const sites = collectShippedSites(namesQueueSchema);
    const texts = sites.map((site) => readLiteralText(site.node)).join("\n");

    expect(new Set(sites.map((site) => site.file))).toEqual(
      new Set([QUEUE_FILE]),
    );
    for (const touch of QUEUE_TOUCHES) {
      expect(texts).toContain(touch);
    }
  });
});

describe("audit log", () => {
  it("has no update anywhere in the package", () => {
    const sites = collectShippedSites(isAuditUpdate);

    expect(sites.map(formatSite)).toEqual([]);
  });

  it("is deleted from only by the retention sweep", () => {
    const sites = collectShippedSites(isAuditDelete);

    expect(sites.map(formatSite)).toEqual([AUDIT_SWEEP]);
  });
});

describe("generation.updated_at", () => {
  it("is written only by the generation store", () => {
    const sites = collectShippedSites(isGenerationWrite);

    expect(sites.length).toBeGreaterThanOrEqual(GENERATION_WRITE_SITES_FLOOR);
    expect(new Set(sites.map((site) => site.file))).toEqual(
      new Set([GENERATION_FILE]),
    );
  });

  it("takes stampWriteTime on every write in the generation store", () => {
    const writes = collectSites(isUpdatedAtWrite, [GENERATION_FILE]);
    const offClock = writes
      .filter(
        (site) => readUpdatedAtWrite(site.node)?.getText() !== WRITE_TIME_STAMP,
      )
      .map(formatSite);

    expect(writes.length).toBeGreaterThanOrEqual(UPDATED_AT_WRITES_FLOOR);
    expect(offClock).toEqual([]);
  });

  it("stamps the database clock on update and on insert", () => {
    const [stamp] = collectSites(isWriteTimeStamp, [GENERATION_FILE]);
    const columns = generateDrizzleJson({ generation }).tables[
      "public.generation"
    ]?.columns;

    expect(stamp?.node.getText()).toContain(`sql\`${DATABASE_CLOCK}\``);
    expect(columns?.updated_at?.default).toBe(DATABASE_CLOCK);
  });
});

describe("pull_request.row_version", () => {
  it("moves on every update and every upsert conflict", () => {
    const updates = collectShippedSites(isPullRequestUpdate).map((site) => ({
      site,
      set: readUpdateSet(site.node),
    }));
    const upserts = collectShippedSites(isPullRequestInsert).flatMap((site) =>
      readUpsertSets(site.node).map((set) => ({ site, set })),
    );
    const writes = [...updates, ...upserts];
    const unbumped = writes
      .filter((write) => !bumpsRowVersion(write.set))
      .map((write) => formatSite(write.site));

    expect(writes.length).toBeGreaterThanOrEqual(
      PULL_REQUEST_WRITE_SITES_FLOOR,
    );
    expect(unbumped).toEqual([]);
  });
});

describe("store spans", () => {
  it("every factory over the handle returns through traceStore", () => {
    const factories = collectShippedSites(isHandleFactory);
    const untraced = factories
      .filter((site) => !callsTraceStore(site.node))
      .map((site) => readFunctionName(site.node));

    expect(factories.length).toBeGreaterThanOrEqual(HANDLE_FACTORIES_FLOOR);
    expect(untraced).toEqual([]);
  });
});
