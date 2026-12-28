import { EXPLANATION_PROMPT } from "../../../src/explanation/answer";
import type { ExplanationPacketInput } from "../../../src/explanation/packet";

const ROW = "a".repeat(99);

export function writeFile(path: string, rows: number, row = ROW): string {
  const body = Array.from({ length: rows }, () => `+${row}\n`).join("");
  return `diff --git a/${path} b/${path}
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/${path}
@@ -0,0 +1,${rows} @@
${body}`;
}

export function makeInput(
  files: readonly string[],
  change: Partial<ExplanationPacketInput> = {},
): ExplanationPacketInput {
  const diff = files.join("");
  return {
    prompt: EXPLANATION_PROMPT,
    title: "Update",
    description: "A change.",
    repo: "octo/hello",
    guides: [],
    baseSha: "a".repeat(40),
    mergeBaseSha: "b".repeat(40),
    headSha: "c".repeat(40),
    complete: true,
    expectedFileCount: files.length,
    additions: diff.match(/^\+(?!\+\+)/gmu)?.length ?? 0,
    deletions: 0,
    diff,
    ...change,
  };
}
