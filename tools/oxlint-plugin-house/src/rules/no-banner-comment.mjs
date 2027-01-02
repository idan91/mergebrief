/** Three or more rule characters at either end of a comment line's text. */
const DIVIDER = /^[-=~#*─━]{3,}|[-=~#*─━]{3,}$/;
const BLOCK_FRAME = /^\*(?!\*)/;

/**
 * @param {string} line
 * @returns {boolean}
 */
function isBanner(line) {
  const text = line.trim().replace(BLOCK_FRAME, "").trim();
  return DIVIDER.test(text);
}

/** @type {import("../types").RuleDefinition} */
export const noBannerComment = {
  meta: {
    type: "suggestion",
    docs: {
      description: "A comment carries no row of dashes or other dividers.",
    },
    messages: {
      banner:
        "Dashed banner comment. Delete it, or keep only a sentence the code cannot show.",
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.value.split("\n").some(isBanner)) {
            context.report({ loc: comment.loc, messageId: "banner" });
          }
        }
      },
    };
  },
};
