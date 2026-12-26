import { useTranslation } from "react-i18next";
import { CombinedVisualTones, type CombinedVisualTone } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./ToneText.module.scss";

export interface ToneTextProps {
  text: string;
  tone: CombinedVisualTone;
}

/** Text in its tone's ink, with the tone also said and, in forced colours, marked. */
export function ToneText({ text, tone }: ToneTextProps) {
  const { t } = useTranslation();

  return (
    <span className={styles["tone"]} data-tone={tone}>
      <InlineCodeText text={text} />
      {tone === CombinedVisualTones.NEUTRAL ? null : (
        <ScreenReaderOnly> {t(`brief.outcome.tone.${tone}`)}</ScreenReaderOnly>
      )}
    </span>
  );
}
