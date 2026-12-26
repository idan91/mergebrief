import type { ExplanationPassage } from "types/explanation";

import { DiffCodeText } from "@web/components/DiffRows/DiffCodeText";
import { usePassageSnippetFacade } from "./usePassageSnippetFacade";
import styles from "./PassageSnippet.module.scss";

export interface PassageSnippetProps {
  passage: ExplanationPassage;
  /** The reader has a comment draft on exactly these lines. */
  drafted: boolean;
}

/** The passage's own lines, wrapped rather than scrolled. */
export function PassageSnippet(props: PassageSnippetProps) {
  const { passage } = props;
  const { lines, file, range, label, notes } = usePassageSnippetFacade(props);

  return (
    <div
      className={styles["snippet"]}
      role="group"
      aria-label={label}
      data-side={passage.side}
    >
      <div className={styles["head"]} title={passage.path}>
        <span>
          {file} · {range}
        </span>
        {notes.map((note) => (
          <span className={styles["note"]} key={note}>
            {note}
          </span>
        ))}
      </div>
      <pre className={styles["code"]}>
        {lines.map(({ content, number, tokens }) => (
          <span className={styles["line"]} key={number}>
            <span aria-hidden="true" className={styles["number"]}>
              {number}
            </span>
            <code>
              <DiffCodeText content={content} tokens={tokens} />
            </code>
          </span>
        ))}
      </pre>
    </div>
  );
}
