import { useTranslation } from "react-i18next";
import type { IntentCheck } from "brief-core/types";
import type { ExplanationAnswer } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { JumpLink } from "../../JumpLink";
import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import { TYPE_LABEL_KEYS } from "./consts";
import { Fact } from "./Fact";
import styles from "./OpeningFacts.module.scss";
import { describeGoals } from "./utils";

const MAX_UNSTATED = 3;

export interface OpeningFactsProps {
  answer: Pick<ExplanationAnswer, "type" | "area" | "why" | "check">;
  terms?: TermUses | undefined;
  intentCheck?: IntentCheck | undefined;
  /** Leads to the outcome the check is about. */
  onShowCheck?: (() => void) | undefined;
  /** `focus` asks for the keyboard to land there too. */
  onShowIntentCheck?: ((focus: boolean) => void) | undefined;
}

export function OpeningFacts({
  answer,
  terms,
  intentCheck,
  onShowCheck,
  onShowIntentCheck,
}: OpeningFactsProps) {
  const { t } = useTranslation();
  const { type, area, why, check } = answer;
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
        <Fact label={t("explanation.page.type")}>
          {t(TYPE_LABEL_KEYS[type])}
        </Fact>
      ) : null}
      {area ? (
        <Fact label={t("explanation.page.area")}>
          <TermText source={answer} field="area" uses={terms} />
        </Fact>
      ) : null}
      {why ? (
        <Fact label={t("explanation.page.why")}>
          <TermText source={answer} field="why" uses={terms} />
        </Fact>
      ) : null}
      {whyUnknown ? (
        <Fact label={t("explanation.page.why")}>
          <span className={styles["unknown"]}>
            {t("explanation.page.whyUnknown")}
          </span>
        </Fact>
      ) : null}
      {check ? (
        <Fact label={t("explanation.page.check")}>
          <TermText source={check} field="text" uses={terms} />{" "}
          {onShowCheck ? (
            <JumpLink main className={styles["link"]} onClick={onShowCheck}>
              {t("explanation.page.goToCheck")}
            </JumpLink>
          ) : null}
        </Fact>
      ) : null}
      {goals ? (
        <Fact label={t("explanation.page.goals")}>
          {goals}{" "}
          {onShowIntentCheck ? (
            <JumpLink
              main
              className={styles["link"]}
              onClick={(event) => onShowIntentCheck(event.detail === 0)}
            >
              {t("explanation.page.seeIntentCheck")}
            </JumpLink>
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
