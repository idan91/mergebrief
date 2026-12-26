import { useTranslation } from "react-i18next";
import type { IntentCheck } from "brief-core/types";
import type { CombinedAnswer } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { LinkButton } from "@web/components/LinkButton";
import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import { TYPE_LABEL_KEYS } from "./consts";
import { Fact } from "./Fact";
import styles from "./OpeningFacts.module.scss";
import { describeGoals } from "./utils";

const MAX_UNSTATED = 3;

export interface OpeningFactsProps {
  answer: Pick<CombinedAnswer, "type" | "area" | "why" | "check">;
  terms?: TermUses | undefined;
  intentCheck?: IntentCheck | undefined;
  /** Leads to the outcome the check is about. */
  onShowCheck?: (() => void) | undefined;
  /** `focus` asks for the keyboard to land there too. */
  onShowIntentCheck?: ((focus: boolean) => void) | undefined;
}

export function OpeningFacts({
  answer: { type, area, why, check },
  terms,
  intentCheck,
  onShowCheck,
  onShowIntentCheck,
}: OpeningFactsProps) {
  const { t } = useTranslation();
  const goals = intentCheck && describeGoals(t, intentCheck);
  // In the brief's own words, so a change the explanation left out still shows.
  const unstated = intentCheck?.doneButUnstated.slice(0, MAX_UNSTATED) ?? [];
  // Answers saved before `area` never asked for a reason, so none is missing.
  const whyUnknown = !why && area !== undefined;
  if (!type && !area && !why && !check && !goals) {
    return null;
  }

  return (
    <dl className={styles["facts"]}>
      {type ? (
        <Fact label={t("combined.explanation.type")}>
          {t(TYPE_LABEL_KEYS[type])}
        </Fact>
      ) : null}
      {area ? (
        <Fact label={t("combined.explanation.area")}>
          <TermText text={area} uses={terms} />
        </Fact>
      ) : null}
      {why ? (
        <Fact label={t("combined.explanation.why")}>
          <TermText text={why} uses={terms} />
        </Fact>
      ) : null}
      {whyUnknown ? (
        <Fact label={t("combined.explanation.why")}>
          <span className={styles["unknown"]}>
            {t("combined.explanation.whyUnknown")}
          </span>
        </Fact>
      ) : null}
      {check ? (
        <Fact label={t("combined.explanation.check")}>
          <TermText text={check.text} uses={terms} />{" "}
          {onShowCheck ? (
            <LinkButton className={styles["link"]} onClick={onShowCheck}>
              {t("combined.explanation.goToCheck")}
            </LinkButton>
          ) : null}
        </Fact>
      ) : null}
      {goals ? (
        <Fact label={t("combined.explanation.goals")}>
          {goals}{" "}
          {onShowIntentCheck ? (
            <LinkButton
              className={styles["link"]}
              onClick={(event) => onShowIntentCheck(event.detail === 0)}
            >
              {t("combined.explanation.seeIntentCheck")}
            </LinkButton>
          ) : null}
          {unstated.length ? (
            <ul className={styles["unstated"]}>
              {unstated.map(({ intent }, index) => (
                <li key={`${index}:${intent}`}>
                  <InlineCodeText text={intent} />
                </li>
              ))}
            </ul>
          ) : null}
        </Fact>
      ) : null}
    </dl>
  );
}
