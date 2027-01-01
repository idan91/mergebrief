import { readTestTitle } from "./test-titles.mjs";

const MAX_LENGTH = 70;

/** @type {import("../types").RuleDefinition} */
export const testTitle = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A test title names the behaviour in at most 70 characters, with no parenthetical.",
    },
    messages: {
      tooLong:
        "Test title is {{length}} characters; the cap is {{max}}. Name the behaviour, not the setup.",
      parenthetical:
        "Test title carries a parenthetical; say it in the sentence or drop it.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const found = readTestTitle(node);
        if (found === undefined) {
          return;
        }
        if (found.title.length > MAX_LENGTH) {
          context.report({
            node: found.node,
            messageId: "tooLong",
            data: {
              length: String(found.title.length),
              max: String(MAX_LENGTH),
            },
          });
        }
        if (found.title.includes("(")) {
          context.report({ node: found.node, messageId: "parenthetical" });
        }
      },
    };
  },
};
