// Every method a pino-shaped logger takes fields on: `logging`'s four levels
// and `child`, plus the two pino levels a raw logger adds.
const LOG_METHODS = new Set([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "child",
]);
// `logging`'s logger routes both keys through its error serializer, which
// reads an error object's cause chain. `err` holds the object by convention;
// `error` is banned only where its value is a name that can hold one.
const ERR_FIELD = "err";
const ERROR_FIELD = "error";
// A name the worker gives a string it read off an error: `message`,
// `failureReason`, `detail`.
const STRING_NAME = /(message|reason|detail|text)$/i;
const LOG_FIELDS_TYPE = "LogFields";
const FUNCTION_NODES = [
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
];

/**
 * One function's view: the error fields written onto each name, its own names,
 * and the names that reach a log call (passed to one, or typed `LogFields`).
 * @typedef {object} Frame
 * @property {Map<string, import("../types").RuleNode[]>} bound
 * @property {Set<string>} params
 * @property {Set<string>} declared
 * @property {Set<string>} logged
 * @property {boolean} returnsLogFields
 */

/**
 * The field name a key spells statically: `err`, `"err"` or `["err"]`, never
 * a computed key read from a variable.
 * @param {import("../types").RuleNode | undefined} key
 * @param {boolean | undefined} computed
 * @returns {string | undefined}
 */
function readStaticName(key, computed) {
  if (key?.type === "Identifier" && computed !== true) {
    return key.name;
  }
  if (key?.type === "Literal" && typeof key.value === "string") {
    return key.value;
  }
  return undefined;
}

/**
 * @param {import("../types").RuleNode | undefined} callee
 * @returns {boolean}
 */
function isLogCall(callee) {
  if (callee?.type !== "MemberExpression") {
    return false;
  }
  const method = readStaticName(callee.property, callee.computed);
  return LOG_METHODS.has(method ?? "");
}

/**
 * Whether an annotation is `: LogFields`, on a binding or a function's return.
 * @param {import("../types").RuleNode | null | undefined} annotation
 * @returns {boolean}
 */
function isLogFieldsAnnotation(annotation) {
  const reference = annotation?.typeAnnotation;
  if (reference?.type !== "TSTypeReference") {
    return false;
  }
  return reference.typeName?.name === LOG_FIELDS_TYPE;
}

/**
 * The name a bare identifier value spells; a Property's value arrives typed
 * `unknown`, since a Literal's value shares the field.
 * @param {unknown} value
 * @returns {string | undefined}
 */
function readIdentifierName(value) {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const type = Reflect.get(value, "type");
  const name = Reflect.get(value, "name");
  return type === "Identifier" && typeof name === "string" ? name : undefined;
}

/**
 * Whether a field can carry an error object into the serializer: any `err`,
 * and an `error` whose value is a bare name not spelled like a string
 * (shorthand `{ error }` included). A member read, a literal or a template
 * under `error` is a string.
 * @param {string | undefined} field
 * @param {unknown} value
 * @returns {boolean}
 */
function isErrorField(field, value) {
  if (field === ERR_FIELD) {
    return true;
  }
  const name = readIdentifierName(value);
  if (field !== ERROR_FIELD || name === undefined) {
    return false;
  }
  return !STRING_NAME.test(name);
}

/**
 * The properties of an object literal that can carry an error object,
 * shorthand `{ err }` included.
 * @param {import("../types").RuleNode | readonly import("../types").RuleNode[] | null | undefined} node
 * @returns {import("../types").RuleNode[]}
 */
function findErrorFields(node) {
  if (node === null || node === undefined || !("type" in node)) {
    return [];
  }
  if (node.type !== "ObjectExpression") {
    return [];
  }
  return (node.properties ?? []).filter(
    (property) =>
      property.type === "Property" &&
      isErrorField(
        readStaticName(property.key, property.computed),
        property.value,
      ),
  );
}

/**
 * The names a log call's argument hands fields through: the argument itself,
 * or a spread inside an object literal argument.
 * @param {import("../types").RuleNode} argument
 * @returns {string[]}
 */
function readPassedNames(argument) {
  if (argument.type === "Identifier") {
    return [argument.name ?? ""];
  }
  return (argument.properties ?? [])
    .filter((property) => property.argument?.type === "Identifier")
    .map((property) => property.argument?.name ?? "");
}

/**
 * @param {boolean} returnsLogFields
 * @param {readonly import("../types").RuleNode[]} [params]
 * @returns {Frame}
 */
function createFrame(returnsLogFields, params = []) {
  return {
    bound: new Map(),
    params: new Set(params.map((param) => param.name ?? "")),
    declared: new Set(),
    logged: new Set(),
    returnsLogFields,
  };
}

/** @type {import("../types").RuleDefinition} */
export const noLogErrField = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A job or provider failure log carries the error's message, never an `err` field or an error object under `error`.",
    },
    messages: {
      violation:
        "A job or provider failure log carries the error's message, never an `err` field or an error object under `error`: the error serializer reads the provider cause chain, which can carry request contents the scrub does not cover.",
    },
  },
  create(context) {
    /** @type {Frame[]} */
    const frames = [createFrame(false)];

    /** @param {readonly import("../types").RuleNode[]} nodes */
    function reportAll(nodes) {
      for (const node of nodes) {
        context.report({ node, messageId: "violation" });
      }
    }

    /**
     * @param {string | undefined} name
     * @param {readonly import("../types").RuleNode[]} nodes
     */
    function bindFields(name, nodes) {
      const frame = frames.at(-1);
      if (name === undefined || nodes.length === 0 || frame === undefined) {
        return;
      }
      frame.bound.set(name, [...(frame.bound.get(name) ?? []), ...nodes]);
    }

    /** @param {import("../types").RuleNode} node */
    function openFrame(node) {
      const frame = createFrame(
        isLogFieldsAnnotation(node.returnType),
        node.params,
      );
      frames.push(frame);
      if (frame.returnsLogFields) {
        reportAll(findErrorFields(node.body));
      }
    }

    // A name logged here but bound in an enclosing function resolves there,
    // and so does a field a callback writes onto a name its caller logs. A
    // parameter is the function's own name when logged, but a field written
    // through it may land on the caller's object.
    function closeFrame() {
      const frame = frames.pop();
      const outer = frames.at(-1);
      for (const name of frame?.logged ?? []) {
        const fields = frame?.bound.get(name);
        const isOwnName =
          frame?.declared.has(name) === true ||
          frame?.params.has(name) === true;
        if (fields !== undefined) {
          reportAll(fields);
        } else if (!isOwnName) {
          outer?.logged.add(name);
        }
      }
      for (const [name, fields] of frame?.bound ?? []) {
        const isOuterName =
          frame?.logged.has(name) !== true &&
          frame?.declared.has(name) !== true;
        if (isOuterName && outer !== undefined) {
          outer.bound.set(name, [...(outer.bound.get(name) ?? []), ...fields]);
        }
      }
    }

    /** @type {import("../types").RuleVisitor} */
    const visitor = {
      CallExpression(node) {
        if (!isLogCall(node.callee)) {
          return;
        }
        for (const argument of node.arguments ?? []) {
          reportAll(findErrorFields(argument));
          for (const name of readPassedNames(argument)) {
            frames.at(-1)?.logged.add(name);
          }
        }
      },
      VariableDeclarator(node) {
        const name = node.id?.name;
        if (name !== undefined) {
          frames.at(-1)?.declared.add(name);
        }
        bindFields(name, findErrorFields(node.init));
        if (
          name !== undefined &&
          isLogFieldsAnnotation(node.id?.typeAnnotation)
        ) {
          frames.at(-1)?.logged.add(name);
        }
      },
      ReturnStatement(node) {
        if (frames.at(-1)?.returnsLogFields === true) {
          reportAll(findErrorFields(node.argument));
        }
      },
      AssignmentExpression(node) {
        const target = node.left;
        if (target?.type === "Identifier") {
          bindFields(target.name, findErrorFields(node.right));
          return;
        }
        if (target?.type !== "MemberExpression") {
          return;
        }
        const field = readStaticName(target.property, target.computed);
        // `.err =` is reported where it is written, whatever holds the fields
        // and wherever they are logged from.
        if (field === ERR_FIELD) {
          context.report({ node: target, messageId: "violation" });
          return;
        }
        if (
          target.object?.type === "Identifier" &&
          isErrorField(field, node.right)
        ) {
          bindFields(target.object.name, [target]);
        }
      },
      "Program:exit": closeFrame,
    };
    for (const type of FUNCTION_NODES) {
      visitor[type] = openFrame;
      visitor[`${type}:exit`] = closeFrame;
    }
    return visitor;
  },
};
