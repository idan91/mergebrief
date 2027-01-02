import { describe, expect, it } from "vitest";
import { findRevisionCallers } from "../../src/generation/revision-callers";

const SPAN = `diff --git a/src/timer.js b/src/timer.js
--- a/src/timer.js
+++ b/src/timer.js
@@ -1 +1 @@
-export const PERIOD = 10;
+export const PERIOD = 30;`;
const CALLER = `diff --git a/src/page.js b/src/page.js
new file mode 100644
--- /dev/null
+++ b/src/page.js
@@ -0,0 +1,2 @@
+import { PERIOD } from "./timer.js";
+export const pageDelay = PERIOD;`;
const INPUT = {
  filteredDiff: SPAN,
  unfilteredDiff: SPAN,
  fullDiff: CALLER,
  sameBase: true,
  unpairableFiles: [],
};
describe("unchanged direct consumers", () => {
  it("binds a direct use of the changed export at both heads", () => {
    expect(findRevisionCallers(INPUT)).toMatchObject([
      {
        file: "src/page.js",
        importLine: 1,
        line: 2,
        source: "src/timer.js",
        name: "PERIOD",
      },
    ]);
  });
  it.each([
    { sameBase: false },
    {
      fullDiff:
        CALLER +
        '\ndiff --git a/index.html b/index.html\n@@ -10 +10 @@\n-  "/src/timer.js": "/src/timer.js"\n+  "/src/timer.js": "/src/other.js"',
    },

    {
      fullDiff:
        CALLER +
        '\ndiff --git a/index.html b/index.html\n@@ -0,0 +1 @@\n+<script type="importmap">{"imports":{"/src/timer.js":"/src/other.js"}}</script>',
    },
    {
      fullDiff:
        CALLER +
        '\ndiff --git a/import-map.json b/import-map.json\n@@ -0,0 +1 @@\n+{"imports":{"./timer.js":"./other.js"}}',
    },
    { unpairableFiles: ["src/timer.js"] },
    { unpairableFiles: ["src/page.js"] },
    { fullDiff: CALLER.replace("pageDelay", "ghp_" + "A".repeat(36)) },
    { fullDiff: CALLER.replaceAll("page.js", "ghp_" + "A".repeat(36) + ".js") },
    { unfilteredDiff: SPAN + "\n" + CALLER },
    { fullDiff: CALLER.replace("./timer", "./other") },
    { fullDiff: CALLER.replace("pageDelay = PERIOD", "pageDelay = 10") },
    {
      fullDiff: CALLER.replace(
        "pageDelay = PERIOD",
        "pageDelay = PERIOD || 10",
      ),
    },
    {
      fullDiff: CALLER.replace(
        "import { PERIOD }",
        "import { PERIOD as OTHER }",
      ),
    },
    { fullDiff: CALLER.replace("new file mode 100644", "") },
    { fullDiff: CALLER.replace("+1,2", "+1,3") },
    { fullDiff: CALLER + "\n+const PERIOD = 5;" },
    { filteredDiff: SPAN.replace("PERIOD = 30", "OTHER = 30") },
    { fullDiff: CALLER.replaceAll("page.js", "../page.js") },
    { fullDiff: CALLER.replaceAll("page.js", "page.test.js") },
    { fullDiff: CALLER + "\n" + CALLER },
  ])("abstains when binding or visibility is uncertain %#", (overrides) => {
    expect(findRevisionCallers({ ...INPUT, ...overrides })).toEqual([]);
  });
  it.each([
    ["/*", "*/"],
    ["const example = `", "`;"],
  ])("rejects an inactive export inside %s", (start, end) => {
    const span =
      SPAN.replace("@@ -1 +1 @@", "@@ -1,4 +1,4 @@\n " + start) +
      "\n " +
      end +
      "\n export const PERIOD = 40;";
    expect(
      findRevisionCallers({
        ...INPUT,
        filteredDiff: span,
        unfilteredDiff: span,
      }),
    ).toEqual([]);
  });
  it.each([
    "default",
    "await",
    "yield",
    "arguments",
    "eval",
    "implements",
    "null",
  ])("rejects %s as a module binding", (binding) => {
    const fullDiff = CALLER.replace("pageDelay", binding);
    expect(findRevisionCallers({ ...INPUT, fullDiff })).toEqual([]);
  });
  it("rejects mismatched delimiters on an import", () => {
    expect(
      findRevisionCallers({
        ...INPUT,
        fullDiff: CALLER.replace('timer.js";', "timer.js';"),
      }),
    ).toEqual([]);
  });
  it("does not spend candidate slots on comments or test files", () => {
    const comment = CALLER.replaceAll("page.js", "note.js").replace(
      "+import",
      "+// import",
    );
    const testFile = CALLER.replaceAll("page.js", "timer.test.js");
    const fullDiff = [comment, testFile, CALLER].join("\n");
    expect(findRevisionCallers({ ...INPUT, fullDiff })).toHaveLength(1);
  });
  it.each([
    ["9007199254740992", "9007199254740993"],
    ["010", "10"],
    ["10", "030"],
  ])("rejects uncertain integer changes %#", (before, after) => {
    const diff = SPAN.replace("10;", before + ";").replace("30;", after + ";");
    expect(
      findRevisionCallers({
        ...INPUT,
        filteredDiff: diff,
        unfilteredDiff: diff,
      }),
    ).toEqual([]);
  });
  it("counts only complete callers towards the evidence limit", () => {
    const rejected =
      CALLER.replace("1,2", "1,3") + "\n+export const unused = 0;";
    const fullDiff = [
      rejected.replaceAll("page.js", "a.js"),
      rejected.replaceAll("page.js", "b.js"),
      CALLER,
    ].join("\n");
    expect(findRevisionCallers({ ...INPUT, fullDiff })).toMatchObject([
      { file: "src/page.js" },
    ]);
  });
  it("bounds known candidates", () => {
    const fullDiff = ["one", "two", "three"]
      .map((name) => CALLER.replaceAll("page.js", name + ".js"))
      .join("\n");
    expect(findRevisionCallers({ ...INPUT, fullDiff })).toHaveLength(2);
  });
});
