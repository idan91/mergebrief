const MAP_NAME = /^[A-Z][A-Za-z0-9]*s$/;

/** @type {import("../types").RuleDefinition} */
export const noAliasedMapImport = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "An enum-like map keeps its own name on import, so every call site reads one vocabulary.",
    },
    messages: {
      violation:
        "`{{imported}}` is an enum-like map: import it under its own name, not as `{{local}}`.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") {
          return;
        }
        for (const specifier of node.specifiers ?? []) {
          const imported = specifier.imported?.name ?? "";
          const local = specifier.local?.name ?? "";
          const isValue = specifier.importKind !== "type";
          const isMap = MAP_NAME.test(imported);
          if (isValue && isMap && imported !== local) {
            context.report({
              node: specifier,
              messageId: "violation",
              data: { imported, local },
            });
          }
        }
      },
    };
  },
};
