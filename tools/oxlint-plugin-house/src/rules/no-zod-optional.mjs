/** @type {import("../types").RuleDefinition} */
export const noZodOptional = {
  meta: {
    type: "problem",
    docs: {
      description:
        "An optional schema field is `.exactOptional()`, matching the interface's `?:`.",
    },
    messages: {
      violation:
        "An optional field is `.exactOptional()`: `.optional()` also admits an explicit `undefined`, so the parsed type stops matching the interface's plain `?:`.",
    },
  },
  create(context) {
    return {
      'CallExpression[callee.property.name="optional"]'(node) {
        context.report({
          node: node.callee?.property ?? node,
          messageId: "violation",
        });
      },
    };
  },
};
