/**
 * True for `z.enum(...)`, however the schema builder is named.
 * @param {import("../types").RuleNode | undefined} callee
 * @returns {boolean}
 */
function isEnumBuilder(callee) {
  return (
    callee?.type === "MemberExpression" && callee.property?.name === "enum"
  );
}

/** @type {import("../types").RuleDefinition} */
export const noLiteralZEnum = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "`z.enum` reads an enum-like map, never a list of string literals.",
    },
    messages: {
      violation:
        "`z.enum` reads the vocabulary's map (`z.enum(Map)`, `Object.values(Map)` or `Map.KEY` members), never the string `{{value}}` retyped.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isEnumBuilder(node.callee)) {
          return;
        }
        const list = node.arguments?.[0];
        if (list?.type !== "ArrayExpression") {
          return;
        }
        for (const element of list.elements ?? []) {
          if (
            element?.type === "Literal" &&
            typeof element.value === "string"
          ) {
            context.report({
              node: element,
              messageId: "violation",
              data: { value: element.value },
            });
          }
        }
      },
    };
  },
};
