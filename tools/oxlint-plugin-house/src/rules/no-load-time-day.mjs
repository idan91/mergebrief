/**
 * True for `describe`, `describe.each(table)`, `test.describe` and the like.
 * @param {import("../types").RuleNode | undefined} callee
 * @returns {boolean}
 */
function namesDescribe(callee) {
  if (callee === undefined) {
    return false;
  }
  if (callee.type === "Identifier") {
    return callee.name === "describe";
  }
  if (callee.type === "MemberExpression") {
    return callee.property?.name === "describe" || namesDescribe(callee.object);
  }
  return callee.type === "CallExpression" && namesDescribe(callee.callee);
}

/** @type {import("../types").RuleDefinition} */
export const noLoadTimeDay = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A test file derives nothing from `new Date()` while it loads: the day it names can end before the tests run.",
    },
    messages: {
      violation:
        "This reads today's date while the file loads, and the tests may run after midnight. Use a window wider than a day, or a fixed date with a fake clock.",
    },
  },
  create(context) {
    /** @type {Set<import("../types").RuleNode>} */
    const suites = new Set();
    let testDepth = 0;

    return {
      CallExpression(node) {
        if (namesDescribe(node.callee)) {
          node.arguments?.forEach((arg) => suites.add(arg));
        }
      },
      NewExpression(node) {
        const readsClock =
          node.callee?.name === "Date" && node.arguments?.length === 0;
        if (testDepth === 0 && readsClock) {
          context.report({ node, messageId: "violation" });
        }
      },
      ":function"(node) {
        testDepth += suites.has(node) ? 0 : 1;
      },
      ":function:exit"(node) {
        testDepth -= suites.has(node) ? 0 : 1;
      },
    };
  },
};
