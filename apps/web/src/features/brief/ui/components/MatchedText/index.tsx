import styles from "./MatchedText.module.scss";

export interface MatchedTextProps {
  text: string;
  /** What the reader searched for, in lower case. Empty marks nothing. */
  match: string;
}

/** Text with the first place a search found marked in it. */
export function MatchedText({ text, match }: MatchedTextProps) {
  const start = match === "" ? -1 : text.toLowerCase().indexOf(match);
  if (start === -1) {
    return text;
  }

  const end = start + match.length;
  return (
    <>
      {text.slice(0, start)}
      <mark className={styles["match"]}>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}
