import { posix } from "node:path";

const FACADE_NAME = /^use[A-Z][A-Za-z0-9]*Facade$/;
const COMPONENT_FOLDER = /^[A-Z][A-Za-z0-9]*$/;
const VIOLATION =
  "`{{name}}` is not `use<Component>Facade` for its component folder `{{folder}}`: one facade per component, and a piece split from it is named for its job, never `use*Facade`.";

/**
 * The one facade name a file's folder allows, or undefined outside a
 * component folder, where no facade belongs.
 * @param {string} filename
 */
function readAllowedFacade(filename) {
  const folder = posix.basename(posix.dirname(filename.replaceAll("\\", "/")));
  if (!COMPONENT_FOLDER.test(folder)) {
    return { folder, allowed: undefined };
  }
  return { folder, allowed: `use${folder}Facade` };
}

/** @type {import("../types").RuleDefinition} */
export const facadeNamedAfterFolder = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A facade is the one `use<Component>Facade` in its component's folder; a split piece is named for its job.",
    },
    messages: {
      file: `The file ${VIOLATION}`,
      function: `The function ${VIOLATION}`,
    },
  },
  create(context) {
    const { folder, allowed } = readAllowedFacade(context.filename);

    /** @param {import("../types").RuleNode} node */
    function checkFunction(node) {
      const name = node.name ?? "";
      if (name !== allowed) {
        context.report({
          node,
          messageId: "function",
          data: { name, folder },
        });
      }
    }

    return {
      Program(node) {
        const file = posix.basename(context.filename.replaceAll("\\", "/"));
        const [stem = ""] = file.split(".");
        if (FACADE_NAME.test(stem) && stem !== allowed) {
          context.report({
            node,
            messageId: "file",
            data: { name: file, folder },
          });
        }
      },
      [`FunctionDeclaration > Identifier.id[name=${FACADE_NAME}]`]:
        checkFunction,
      [`VariableDeclarator[init.type=/Function/] > Identifier.id[name=${FACADE_NAME}]`]:
        checkFunction,
    };
  },
};
