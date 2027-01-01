import { Fragment, type ReactNode } from "react";

import styles from "./InlineCodeText.module.scss";
import { splitInlineCode } from "brief-core/inline-code";

export interface InlineCodeTextProps {
  /** Plain model or tracker text; only backtick spans gain markup. */
  text: string;
  renderText?: ((text: string, offset: number) => ReactNode) | undefined;
}

/** Text with its backtick spans set as inline code, inside any text element. */
export function InlineCodeText({ text, renderText }: InlineCodeTextProps) {
  const segments = splitInlineCode(text);
  return (
    <>
      {segments.map((segment) =>
        segment.code ? (
          <code className={styles["code"]} key={segment.offset}>
            {renderText
              ? renderText(segment.text, segment.offset + 1)
              : segment.text}
          </code>
        ) : (
          <Fragment key={segment.offset}>
            {renderText
              ? renderText(segment.text, segment.offset)
              : segment.text}
          </Fragment>
        ),
      )}
    </>
  );
}
