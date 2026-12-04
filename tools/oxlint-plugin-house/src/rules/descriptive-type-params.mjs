/**
 * @param {unknown} value
 * @returns {value is import("../types").RuleNode}
 */
function isNode(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

/**
 * A type parameter's name: the parser hands an Identifier node, not a string.
 * @param {import("../types").RuleNode} parameter
 * @returns {import("../types").RuleNode | undefined}
 */
function readNameNode(parameter) {
  /** @type {unknown} */
  const name = parameter.name;
  return isNode(name) ? name : undefined;
}

/** @type {import("../types").RuleDefinition} */
export const descriptiveTypeParams = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Generic type parameters get descriptive names when more than one is in play; a lone `T` stays legal.",
    },
    messages: {
      violation:
        "`{{name}}` sits beside other type parameters: name what it stands for (`Key`, `Value`, `Failure`).",
    },
  },
  create(context) {
    return {
      TSTypeParameterDeclaration(node) {
        const parameters = node.params ?? [];
        if (parameters.length < 2) {
          return;
        }
        for (const parameter of parameters) {
          const nameNode = readNameNode(parameter);
          const name = nameNode?.name ?? "";
          if (nameNode !== undefined && name.length === 1) {
            context.report({
              node: nameNode,
              messageId: "violation",
              data: { name },
            });
          }
        }
      },
    };
  },
};
