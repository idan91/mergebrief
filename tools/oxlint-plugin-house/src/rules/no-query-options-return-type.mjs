const BUILDER = "/^build[A-Z][A-Za-z0-9]*QueryOptions$/";

/** @type {import("../types").RuleDefinition} */
export const noQueryOptionsReturnType = {
  meta: {
    type: "suggestion",
    docs: {
      description: "A `build*QueryOptions` builder infers its return type.",
    },
    messages: {
      violation:
        "A `build*QueryOptions` builder infers its return: the inferred type carries the query-key tag `setQueryData` and `useQuery` read back.",
    },
  },
  create(context) {
    /** @param {import("../types").RuleNode} node */
    function checkBuilder(node) {
      if (node.returnType !== null && node.returnType !== undefined) {
        context.report({ node: node.returnType, messageId: "violation" });
      }
    }

    return {
      [`FunctionDeclaration[id.name=${BUILDER}]`]: checkBuilder,
      [`VariableDeclarator[id.name=${BUILDER}] > :function`]: checkBuilder,
    };
  },
};
