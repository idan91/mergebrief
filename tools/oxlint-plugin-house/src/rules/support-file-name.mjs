import { posix } from "node:path";

const TEST_FOLDER = "test";
const SOURCE_FOLDER = "src";

/** A retired support name and the default name that replaces it. */
const RETIRED_NAMES = new Map([
  ["helpers", { replacement: "utils", legalUnderTest: true }],
  ["constants", { replacement: "consts", legalUnderTest: false }],
]);

/**
 * True for a file inside a member's `test/` folder: the last `test` segment
 * of its path has no `src` below it.
 * @param {readonly string[]} folders
 * @returns {boolean}
 */
function isUnderTestFolder(folders) {
  const testIndex = folders.lastIndexOf(TEST_FOLDER);
  return (
    testIndex !== -1 && !folders.slice(testIndex + 1).includes(SOURCE_FOLDER)
  );
}

/** @type {import("../types").RuleDefinition} */
export const supportFileName = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "In source `helpers` is `utils` and `constants` is `consts`; `helpers` stays legal under `test/`.",
    },
    messages: {
      violation:
        "`{{file}}` takes a retired support name: name it `{{replacement}}`, or for what it owns.",
    },
  },
  create(context) {
    return {
      Program(node) {
        const normalized = context.filename.replaceAll("\\", "/");
        const file = posix.basename(normalized);
        const [stem = ""] = file.split(".");
        const retired = RETIRED_NAMES.get(stem);
        if (retired === undefined) {
          return;
        }
        const folders = posix.dirname(normalized).split("/");
        if (retired.legalUnderTest && isUnderTestFolder(folders)) {
          return;
        }

        context.report({
          node,
          messageId: "violation",
          data: { file, replacement: retired.replacement },
        });
      },
    };
  },
};
