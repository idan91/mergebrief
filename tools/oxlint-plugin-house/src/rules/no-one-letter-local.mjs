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
 * Every identifier a binding pattern declares under a name its author chose:
 * a plain name, a renamed field, an array slot, a default or a rest element.
 * A shorthand field (`const { t } = useTranslation()`) takes its owner's name.
 * @param {unknown} pattern
 * @returns {import("../types").RuleNode[]}
 */
function listChosenNames(pattern) {
  if (!isNode(pattern)) {
    return [];
  }
  switch (pattern.type) {
    case "Identifier": {
      return [pattern];
    }
    case "ObjectPattern": {
      return (pattern.properties ?? []).flatMap((property) => {
        if (property.type === "RestElement") {
          return listChosenNames(property.argument);
        }
        return property.shorthand === true
          ? []
          : listChosenNames(property.value);
      });
    }
    case "ArrayPattern": {
      return (pattern.elements ?? []).flatMap((element) =>
        listChosenNames(element),
      );
    }
    case "AssignmentPattern": {
      return listChosenNames(pattern.left);
    }
    case "RestElement": {
      return listChosenNames(pattern.argument);
    }
    default: {
      return [];
    }
  }
}

/** @type {import("../types").RuleDefinition} */
export const noOneLetterLocal = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "No one-letter locals: a declared variable, loop counter or caught error names what it holds.",
    },
    messages: {
      violation:
        "`{{name}}` is a one-letter local: name what it holds (`index`, `entry`, `error`).",
    },
  },
  create(context) {
    /** @param {unknown} pattern */
    function reportShortNames(pattern) {
      for (const identifier of listChosenNames(pattern)) {
        const name = identifier.name ?? "";
        if (name.length === 1) {
          context.report({
            node: identifier,
            messageId: "violation",
            data: { name },
          });
        }
      }
    }

    return {
      VariableDeclarator(node) {
        reportShortNames(node.id);
      },
      CatchClause(node) {
        reportShortNames(node.param);
      },
    };
  },
};
