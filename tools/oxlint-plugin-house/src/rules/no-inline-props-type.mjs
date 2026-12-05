const COMPONENT = "/^[A-Z]/";

/**
 * Whether a parameter's annotation spells an object type in place: a type
 * literal itself, or one inside a union, an intersection or a generic's
 * arguments (`Readonly<{ ... }>`).
 * @param {import("../types").RuleNode | null | undefined} node
 * @returns {boolean}
 */
function containsTypeLiteral(node) {
  if (node === null || node === undefined) {
    return false;
  }
  if (node.type === "TSTypeLiteral") {
    return true;
  }
  const members = node.types ?? node.typeArguments?.params ?? [];
  return members.some((member) => containsTypeLiteral(member));
}

/** @type {import("../types").RuleDefinition} */
export const noInlinePropsType = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A component's props are an exported interface in its file, never an inline type in the signature.",
    },
    messages: {
      violation:
        "Props are an exported `interface XProps` declared in the component file, never an inline object type in the signature.",
    },
  },
  create(context) {
    /** @type {Set<import("../types").RuleNode>} */
    const seen = new Set();

    /** @param {import("../types").RuleNode} node */
    function checkComponent(node) {
      if (seen.has(node)) {
        return;
      }
      seen.add(node);
      const [props] = node.params ?? [];
      const annotation = props?.typeAnnotation ?? props?.left?.typeAnnotation;
      if (containsTypeLiteral(annotation?.typeAnnotation)) {
        context.report({ node: annotation ?? node, messageId: "violation" });
      }
    }

    return {
      [`FunctionDeclaration[id.name=${COMPONENT}]`]: checkComponent,
      [`FunctionExpression[id.name=${COMPONENT}]`]: checkComponent,
      [`VariableDeclarator[id.name=${COMPONENT}] > :function`]: checkComponent,
      [`VariableDeclarator[id.name=${COMPONENT}] > CallExpression > :function`]:
        checkComponent,
    };
  },
};
