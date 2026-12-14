import { InlineCodeText } from "@web/components/InlineCodeText";
import { Mention } from "../../Mention";
import { findSourceMentions, splitMentionText } from "../../mentions";

export interface ProseProps {
  text: string;
  inlineCode?: boolean;
}

export function Prose({ text, inlineCode }: ProseProps) {
  const parts = splitMentionText(text, findSourceMentions(text));
  // Preserve literal and multi-backtick spans as source.
  const markCode = inlineCode && !/``|~~~|\\`/.test(text);
  const marked = parts.map((part, index) => {
    if (part.mention === undefined) {
      const start = parts[index - 1]?.mention?.end ?? 0;
      return markCode ? (
        <InlineCodeText text={part.text} key={start} />
      ) : (
        part.text
      );
    }
    return (
      <Mention
        key={part.mention.start}
        kind={part.mention.kind}
        target={part.mention.target}
      >
        {part.text}
      </Mention>
    );
  });
  return marked;
}
