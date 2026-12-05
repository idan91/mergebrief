const LOG_METHODS = new Set(["error", "warn", "info", "debug"]);

/** The last word of a name that holds a secret: `operatorToken`, `password`. */
const SECRET_WORDS = new Set([
  "token",
  "secret",
  "password",
  "passwd",
  "pat",
  "authorization",
  "cookie",
  "credential",
  "credentials",
]);

/** Two-word secret names whose last word alone is innocent: `apiKey`, `databaseUrl`. */
const SECRET_PAIRS = new Set([
  "api key",
  "private key",
  "connection string",
  "database url",
]);

/**
 * `operatorToken`, `OPERATOR_TOKEN` and `operator_token` all read as
 * `["operator", "token"]`.
 * @param {string} name
 * @returns {string[]}
 */
function splitWords(name) {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_$-]+/)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}

/**
 * @param {string} name
 * @returns {boolean}
 */
function isSecretName(name) {
  const words = splitWords(name);
  const last = words.at(-1) ?? "";
  const lastPair = words.slice(-2).join(" ");
  return SECRET_WORDS.has(last) || SECRET_PAIRS.has(lastPair);
}

/**
 * The name an interpolated value is read under: a variable's own name or the
 * field a member access ends on. Calls and computed keys name nothing.
 * @param {import("../types").RuleNode | null | undefined} node
 * @returns {import("../types").RuleNode | undefined}
 */
function readNamedValue(node) {
  switch (node?.type) {
    case "Identifier": {
      return node;
    }
    case "MemberExpression": {
      return node.computed === true ? undefined : node.property;
    }
    case "ChainExpression":
    case "TSNonNullExpression": {
      return readNamedValue(node.expression);
    }
    case "LogicalExpression": {
      return readNamedValue(node.left);
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Every value a message spells into its text, through template slots and
 * string concatenation.
 * @param {import("../types").RuleNode | undefined} message
 * @returns {import("../types").RuleNode[]}
 */
function listInterpolated(message) {
  if (message?.type === "TemplateLiteral") {
    return [...(message.expressions ?? [])];
  }
  if (message?.type === "BinaryExpression" && message.operator === "+") {
    return [message.left, message.right].flatMap((side) => {
      if (side === undefined || side.type === "Literal") {
        return [];
      }
      return [side, ...listInterpolated(side)];
    });
  }
  return [];
}

/**
 * @param {import("../types").RuleNode | undefined} callee
 * @returns {boolean}
 */
function isLogCall(callee) {
  if (callee?.type !== "MemberExpression" || callee.computed === true) {
    return false;
  }
  return LOG_METHODS.has(callee.property?.name ?? "");
}

/** @type {import("../types").RuleDefinition} */
export const noSecretInLogMessage = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A secret-named value never rides inside a log message. Leave it out of the line. Only the `logging` package's logger redacts, and only a field under a key in `SECRET_KEYS` (packages/logging/src/logger.ts): a field under any other key prints verbatim, and `console` prints every field verbatim.",
    },
    messages: {
      violation:
        "`{{name}}` names a secret: keep it out of the message text. On a `console` call leave it out of the line, because `console` redacts nothing. On the `logging` package's logger leave it out, or pass it as a field under a key in `SECRET_KEYS` (packages/logging/src/logger.ts), such as `{ token: value }`; under any other key it prints verbatim.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node.callee)) {
          return;
        }
        for (const value of listInterpolated(node.arguments?.[0])) {
          const named = readNamedValue(value);
          const name = named?.name ?? "";
          if (named !== undefined && isSecretName(name)) {
            context.report({
              node: named,
              messageId: "violation",
              data: { name },
            });
          }
        }
      },
    };
  },
};
