import { Prose } from "./Prose";
import { splitFencedBlocks } from "./utils";

export interface MentionTextProps {
  /** Markdown source a person wrote, shown as written rather than rendered. */
  text: string;
  inlineCode?: boolean;
}

/** Unrendered markdown with its mentions marked where the renderer would mark them. */
export function MentionText({ text, inlineCode = false }: MentionTextProps) {
  if (!inlineCode) {
    return <Prose text={text} />;
  }
  const blocks = splitFencedBlocks(text);
  return blocks.map((block) =>
    block.fenced ? (
      block.text
    ) : (
      <Prose key={block.start} text={block.text} inlineCode />
    ),
  );
}
