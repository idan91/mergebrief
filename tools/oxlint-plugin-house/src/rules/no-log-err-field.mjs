const LOG_METHODS = new Set(["error", "warn", "info", "debug", "child"]);
const ERR_FIELD = "err";

/**
 * The field name a key spells statically: `err`, `"err"` or `["err"]`, never
 * a computed key read from a variable.
 * @param {import("../types").RuleNode | undefined} key
 * @param {boolean | undefined} computed
 * @returns {string | undefined}
 */
function readStaticName(key, computed) {
  if (key?.type === "Identifier" && computed !== true) {
    return key.name;
  }
  if (key?.type === "Literal" && typeof key.value === "string") {
    return key.value;
  }
  return undefined;
}

/**
 * @param {import("../types").RuleNode | undefined} callee
 * @returns {boolean}
 */
function isLogCall(callee) {
  if (callee?.type !== "MemberExpression") {
    return false;
  }
  const method = readStaticName(callee.property, callee.computed);
  return LOG_METHODS.has(method ?? "");
}

/** @type {import("../types").RuleDefinition} */
export const noLogErrField = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A job or provider failure log carries the error's message, never the error object under an `err` field.",
    },
    messages: {
      violation:
        "No `err` field on a job log: a provider cause chain can carry request contents the scrub does not cover. Log the message only.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node.callee)) {
          return;
        }
        for (const argument of node.arguments ?? []) {
          for (const property of argument.properties ?? []) {
            const name = readStaticName(property.key, property.computed);
            if (property.type === "Property" && name === ERR_FIELD) {
              context.report({ node: property, messageId: "violation" });
            }
          }
        }
      },
      AssignmentExpression(node) {
        const target = node.left;
        if (target?.type !== "MemberExpression") {
          return;
        }
        if (readStaticName(target.property, target.computed) === ERR_FIELD) {
          context.report({ node: target, messageId: "violation" });
        }
      },
    };
  },
};
