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

/**
 * @param {import("../types").RuleNode} node
 * @returns {boolean}
 */
function readsClock(node) {
  return (
    node.type === "NewExpression" &&
    node.callee?.name === "Date" &&
    node.arguments?.length === 0
  );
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
        const args = node.arguments ?? [];
        if (testDepth === 0 && args.some((arg) => readsClock(arg))) {
          context.report({ node, messageId: "violation" });
        }
        if (namesDescribe(node.callee)) {
          args.forEach((arg) => suites.add(arg));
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
