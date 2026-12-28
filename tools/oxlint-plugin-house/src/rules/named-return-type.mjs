const FACADE_NAME = /^use[A-Z][A-Za-z0-9]*Facade$/;
const FUNCTION_VALUES = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
]);

/**
 * An object literal, or a choice where either side is one. `as const` and
 * `satisfies` leave the shape unnamed; `as Shape` names it.
 * @param {import("../types").RuleNode | null | undefined} node
 * @returns {boolean}
 */
function buildsObject(node) {
  if (node === null || node === undefined) {
    return false;
  }
  switch (node.type) {
    case "ObjectExpression":
      return true;
    case "ConditionalExpression":
      return buildsObject(node.consequent) || buildsObject(node.alternate);
    case "TSSatisfiesExpression":
      return buildsObject(node.expression);
    case "TSAsExpression":
      return (
        node.typeAnnotation?.typeName?.name === "const" &&
        buildsObject(node.expression)
      );
    default:
      return false;
  }
}

/**
 * An object type written in place, alone, in a union or inside a `Promise`.
 * @param {import("../types").RuleNode | null | undefined} node
 * @returns {boolean}
 */
function spellsObjectType(node) {
  if (node === null || node === undefined) {
    return false;
  }
  if (node.type === "TSTypeLiteral") {
    return true;
  }
  if (node.type === "TSUnionType") {
    return node.types?.some((member) => spellsObjectType(member)) ?? false;
  }
  if (node.type === "TSTypeReference" && node.typeName?.name === "Promise") {
    return spellsObjectType(node.typeArguments?.params?.[0]);
  }
  return false;
}

/** @type {import("../types").RuleDefinition} */
export const namedReturnType = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "An exported function that returns an object names the object's type. A component's `use*Facade` hook infers.",
    },
    messages: {
      violation:
        "An exported function that returns an object annotates its return with a named type, declared separately.",
    },
  },
  create(context) {
    /** @type {Set<import("../types").RuleNode>} */
    const unnamed = new Set();
    /** @type {import("../types").RuleNode[]} */
    const enclosing = [];

    /**
     * @param {import("../types").RuleNode} fn
     * @param {string} name
     */
    function checkExported(fn, name) {
      if (FACADE_NAME.test(name)) {
        return;
      }
      if (fn.returnType === null || fn.returnType === undefined) {
        unnamed.add(fn);
        return;
      }
      if (spellsObjectType(fn.returnType.typeAnnotation)) {
        context.report({ node: fn.returnType, messageId: "violation" });
      }
    }

    /**
     * @param {import("../types").RuleNode | undefined} fn
     * @param {import("../types").RuleNode | null | undefined} returned
     */
    function checkReturned(fn, returned) {
      if (fn !== undefined && unnamed.has(fn) && buildsObject(returned)) {
        unnamed.delete(fn);
        context.report({ node: fn, messageId: "violation" });
      }
    }

    return {
      ":matches(ExportNamedDeclaration, ExportDefaultDeclaration) > FunctionDeclaration"(
        node,
      ) {
        checkExported(node, node.id?.name ?? "");
      },
      "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator"(
        node,
      ) {
        const { id, init } = node;
        const isTyped = Boolean(id?.typeAnnotation);
        if (init && FUNCTION_VALUES.has(init.type) && !isTyped) {
          checkExported(init, id?.name ?? "");
        }
      },
      ":function"(node) {
        enclosing.push(node);
        if (node.body !== undefined && "type" in node.body) {
          checkReturned(node, node.body);
        }
      },
      ":function:exit"() {
        enclosing.pop();
      },
      ReturnStatement(node) {
        checkReturned(enclosing.at(-1), node.argument);
      },
    };
  },
};
