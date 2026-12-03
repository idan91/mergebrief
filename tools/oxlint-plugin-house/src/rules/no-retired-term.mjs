import { readTestTitle } from "./test-titles.mjs";

const WORD_JOIN = /([a-z0-9])([A-Z])/g;
const SEPARATORS = /[\s*_-]+/g;

/**
 * @param {unknown} option
 * @returns {string[]}
 */
function readTerms(option) {
  if (
    typeof option !== "object" ||
    option === null ||
    !("terms" in option) ||
    !Array.isArray(option.terms)
  ) {
    return [];
  }
  return option.terms.filter((term) => typeof term === "string");
}

/**
 * One spelling for every casing and line break: `oldName`, `OLD_NAME`,
 * `old-name` and a JSDoc `Old` / `* name` all read `old name`.
 * @param {string} text
 * @returns {string}
 */
function normalizeWords(text) {
  return text
    .replaceAll(WORD_JOIN, "$1 $2")
    .replaceAll(SEPARATORS, " ")
    .toLowerCase();
}

/**
 * A whole-word pattern for a term and its plural.
 * @param {string} term
 * @returns {RegExp}
 */
function buildTermPattern(term) {
  const words = normalizeWords(term).trim();
  const plural = words.endsWith("y")
    ? `${words.slice(0, -1)}(?:y|ies)`
    : `${words}(?:e?s)?`;
  return new RegExp(`\\b${plural}\\b`);
}

/** @type {import("../types").RuleDefinition} */
export const noRetiredTerm = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A retired domain name never returns in an identifier, a comment or a test title; CONTEXT.md names the term that replaced it.",
    },
    schema: [
      {
        type: "object",
        properties: { terms: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
    messages: {
      violation:
        "`{{term}}` is a retired name: use the term CONTEXT.md lists it under.",
    },
  },
  create(context) {
    const patterns = readTerms(context.options[0]).map((term) => ({
      term,
      pattern: buildTermPattern(term),
    }));

    /** @param {string} text */
    function findTerm(text) {
      const words = normalizeWords(text);
      return patterns.find(({ pattern }) => pattern.test(words))?.term;
    }

    /** @param {import("../types").RuleNode} node */
    function checkName(node) {
      const term = findTerm(node.name ?? "");
      if (term !== undefined) {
        context.report({ node, messageId: "violation", data: { term } });
      }
    }

    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const term = findTerm(comment.value);
          if (term !== undefined) {
            context.report({
              loc: comment.loc,
              messageId: "violation",
              data: { term },
            });
          }
        }
      },
      Identifier: checkName,
      JSXIdentifier: checkName,
      CallExpression(node) {
        const found = readTestTitle(node);
        const term = found === undefined ? undefined : findTerm(found.title);
        if (found !== undefined && term !== undefined) {
          context.report({
            node: found.node,
            messageId: "violation",
            data: { term },
          });
        }
      },
    };
  },
};
