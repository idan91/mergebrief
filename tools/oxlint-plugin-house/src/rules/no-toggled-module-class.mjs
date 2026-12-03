const STYLE_MODULE = /\.module\.s?css$/;

/**
 * Whether a branch adds no class: the empty half of an on/off toggle.
 * @param {import("../types").RuleNode | undefined} node
 */
function isEmptyBranch(node) {
  if (node?.type === "Identifier") {
    return node.name === "undefined";
  }
  if (node?.type === "Literal") {
    return node.value === null || node.value === "" || node.value === false;
  }
  return false;
}

/** @type {import("../types").RuleDefinition} */
export const noToggledModuleClass = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "CSS targets attributes, never a CSS-module class toggled on state.",
    },
    messages: {
      violation:
        "A CSS-module class toggled on state: write the state as a `data-*` attribute (`data-state`, `data-variant`, or one named for its axis) and target it from the module.",
    },
  },
  create(context) {
    /** @type {Set<string>} */
    const styleModules = new Set();

    /** @param {import("../types").RuleNode | undefined} node */
    function isModuleClass(node) {
      const object =
        node?.type === "MemberExpression" ? node.object : undefined;
      return (
        object?.type === "Identifier" && styleModules.has(object.name ?? "")
      );
    }

    return {
      ImportDeclaration(node) {
        const source = node.source?.value;
        if (typeof source !== "string" || !STYLE_MODULE.test(source)) {
          return;
        }
        for (const specifier of node.specifiers ?? []) {
          const name = specifier.local?.name;
          if (name !== undefined) {
            styleModules.add(name);
          }
        }
      },
      'LogicalExpression[operator="&&"]'(node) {
        if (isModuleClass(node.right)) {
          context.report({ node, messageId: "violation" });
        }
      },
      ConditionalExpression(node) {
        const { consequent, alternate } = node;
        const toggles =
          (isModuleClass(consequent) &&
            (isModuleClass(alternate) || isEmptyBranch(alternate))) ||
          (isModuleClass(alternate) && isEmptyBranch(consequent));
        if (toggles) {
          context.report({ node, messageId: "violation" });
        }
      },
      "ObjectExpression > Property[computed=true]"(node) {
        if (isModuleClass(node.key)) {
          context.report({ node, messageId: "violation" });
        }
      },
    };
  },
};
