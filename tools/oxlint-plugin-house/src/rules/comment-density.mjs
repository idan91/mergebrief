const MAX_RATIO = 0.4;
const MIN_LINES = 30;

/** @type {import("../types").RuleDefinition} */
export const commentDensity = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A file that is mostly comment is harder to read, not easier. `comment-run` caps one block; this caps how much of the file is prose.",
    },
    messages: {
      dense:
        "{{percent}}% of this file is comment ({{comment}} comment lines to {{code}} code lines); the cap is {{cap}}%. Delete the comments that restate the code rather than shortening them.",
    },
  },
  create(context) {
    return {
      Program(node) {
        const lines = context.sourceCode.lines;
        const commented = new Set();

        for (const comment of context.sourceCode.getAllComments()) {
          for (
            let line = comment.loc.start.line;
            line <= comment.loc.end.line;
            line++
          ) {
            commented.add(line);
          }
        }

        let code = 0;
        for (const [index, text] of lines.entries()) {
          if (text.trim() === "" || commented.has(index + 1)) {
            continue;
          }
          code += 1;
        }

        const comment = commented.size;
        const total = comment + code;
        if (total < MIN_LINES || comment / total <= MAX_RATIO) {
          return;
        }

        context.report({
          node,
          messageId: "dense",
          data: {
            percent: String(Math.round((comment / total) * 100)),
            comment: String(comment),
            code: String(code),
            cap: String(Math.round(MAX_RATIO * 100)),
          },
        });
      },
    };
  },
};
