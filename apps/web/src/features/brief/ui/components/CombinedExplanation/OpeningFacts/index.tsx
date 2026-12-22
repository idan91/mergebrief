import { useTranslation } from "react-i18next";
import type { IntentCheck } from "brief-core/types";
import type { CombinedAnswer } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { LinkButton } from "@web/components/LinkButton";
import styles from "./OpeningFacts.module.scss";
import { describeGoals } from "./utils";

export interface OpeningFactsProps {
  answer: Pick<CombinedAnswer, "area" | "why">;
  intentCheck?: IntentCheck | undefined;
  /** `focus` asks for the keyboard to land there too. */
  onShowIntentCheck?: ((focus: boolean) => void) | undefined;
}

export function OpeningFacts({
  answer: { area, why },
  intentCheck,
  onShowIntentCheck,
}: OpeningFactsProps) {
  const { t } = useTranslation();
  const goals = intentCheck && describeGoals(t, intentCheck);
  if (!area && !why && !goals) {
    return null;
  }

  return (
    <dl className={styles["facts"]}>
      {area ? (
        <div>
          <dt>{t("combined.explanation.area")}</dt>
          <dd>
            <InlineCodeText text={area} />
          </dd>
        </div>
      ) : null}
      {why ? (
        <div>
          <dt>{t("combined.explanation.why")}</dt>
          <dd>
            <InlineCodeText text={why} />
          </dd>
        </div>
      ) : null}
      {goals ? (
        <div>
          <dt>{t("combined.explanation.goals")}</dt>
          <dd>
            {goals}{" "}
            {onShowIntentCheck ? (
              <LinkButton
                className={styles["link"]}
                onClick={(event) => onShowIntentCheck(event.detail === 0)}
              >
                {t("combined.explanation.seeIntentCheck")}
              </LinkButton>
            ) : null}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
