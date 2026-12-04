/** @type {import("../types").RuleDefinition} */
export const noTopLevelArrow = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Function declarations over arrow consts at top level, exported or not. A const typed by a function type (`const handler: Handler = (c) => ...`) keeps the arrow, since a declaration cannot carry that type; a `let` holding a callback it later swaps is a variable, not a function.",
    },
    messages: {
      violation:
        "A top-level function is a declaration: write `function {{name}}(...)` instead of an arrow const.",
    },
  },
  create(context) {
    /** @param {import("../types").RuleNode} node */
    function reportArrow(node) {
      if (node.id?.typeAnnotation) {
        return;
      }
      const name = node.id?.name ?? "";
      context.report({ node, messageId: "violation", data: { name } });
    }

    return {
      'Program > VariableDeclaration[kind="const"] > VariableDeclarator[init.type="ArrowFunctionExpression"]':
        reportArrow,
      'Program > ExportNamedDeclaration > VariableDeclaration[kind="const"] > VariableDeclarator[init.type="ArrowFunctionExpression"]':
        reportArrow,
    };
  },
};
