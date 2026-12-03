const SELECTOR_METHODS = "querySelector|querySelectorAll|closest|matches";
const ATTRIBUTE_METHODS = "getAttribute|hasAttribute";
const DATA_SELECTOR = "[data-";
const DATA_NAME = "data-";

/**
 * The literal text an argument carries: a string's value, or a template's
 * static parts joined, so an interpolated constant never reads as a literal.
 * @param {import("../types").RuleNode | undefined} node
 */
function readLiteralText(node) {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return { text: node.value, leading: node.value };
  }
  if (node?.type === "TemplateLiteral" && node.quasis !== undefined) {
    const parts = node.quasis.map((quasi) => quasi.value.cooked ?? "");
    return { text: parts.join(""), leading: parts[0] ?? "" };
  }
  return undefined;
}

/** @type {import("../types").RuleDefinition} */
export const noDataAttributeLiteral = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A data attribute runtime code queries is read through an exported constant, never a bare literal.",
    },
    messages: {
      violation:
        "A queried `data-*` attribute is a behavioural attribute: export its name or selector as a constant with its own doc comment and read it through that, never a literal at the query site.",
    },
  },
  create(context) {
    return {
      [`CallExpression[callee.property.name=/^(${SELECTOR_METHODS})$/]`](node) {
        const argument = readLiteralText(node.arguments?.[0]);
        if (argument?.text.includes(DATA_SELECTOR)) {
          context.report({ node, messageId: "violation" });
        }
      },
      [`CallExpression[callee.property.name=/^(${ATTRIBUTE_METHODS})$/]`](
        node,
      ) {
        const argument = readLiteralText(node.arguments?.[0]);
        if (argument?.leading.startsWith(DATA_NAME)) {
          context.report({ node, messageId: "violation" });
        }
      },
    };
  },
};
