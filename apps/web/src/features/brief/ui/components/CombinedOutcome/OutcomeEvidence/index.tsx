import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { CombinedOutcome, CombinedPassage } from "types/combined";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { useOutcomeEvidenceFacade } from "./useOutcomeEvidenceFacade";
import styles from "./OutcomeEvidence.module.scss";

export interface OutcomeEvidenceProps {
  headingId: string;
  planActions?: ReactNode;
  outcome: CombinedOutcome;
  expanded: boolean;
  onToggle: () => void;
  onOpenCode: (passage: CombinedPassage) => boolean | void;
  hasDraft?: ((passage: CombinedPassage) => boolean) | undefined;
}

export function OutcomeEvidence({
  headingId,
  planActions,
  outcome,
  expanded,
  onToggle,
  hasDraft,
  onOpenCode,
}: OutcomeEvidenceProps) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState<CombinedPassage>();
  const snippet = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const { passage, description, selected, setSelected, options, lines } =
    useOutcomeEvidenceFacade(outcome, expanded);
  const rotation = expanded ? IconRotations.NONE : IconRotations.THREE_QUARTERS;
  const toggleLabel = expanded
    ? t("brief.outcome.hide")
    : t("brief.outcome.snippet");
  const descriptionId = useId();
  const openId = useId();

  function dismissSnippet(event: KeyboardEvent) {
    if (event.key !== "Escape" || !expanded) {
      return;
    }
    event.stopPropagation();
    trigger.current?.focus();
    onToggle();
  }

  return (
    <div className={styles["evidence"]}>
      <div className={styles["actions"]}>
        <Button
          onKeyDown={dismissSnippet}
          ref={trigger}
          aria-describedby={headingId}
          size={ButtonSizes.SM}
          aria-expanded={expanded}
          aria-controls={snippet}
          onClick={onToggle}
        >
          <Icon
            name={IconNames.CARET_DOWN}
            rotation={rotation}
            size={IconSizes.SM}
          />
          {toggleLabel}
        </Button>
        <Button
          onKeyDown={dismissSnippet}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          id={openId}
          aria-describedby={descriptionId}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            const missed = onOpenCode(passage) === false;
            setUnavailable(missed ? passage : undefined);
            if (missed && !expanded) {
              onToggle();
            }
          }}
        >
          {passage.label ? (
            <InlineCodeText text={passage.label} />
          ) : (
            t(`brief.outcome.view.${passage.kind}`)
          )}
          <Icon name={IconNames.ARROW_UP_RIGHT} size={IconSizes.MD} />
        </Button>
        {planActions}
      </div>
      <div id={snippet} hidden={!expanded}>
        {options.length > 0 ? (
          <label className={styles["picker"]}>
            {t("brief.outcome.evidence")}
            <select
              onKeyDown={dismissSnippet}
              aria-label={t("brief.outcome.evidenceFor", {
                title: outcome.title,
              })}
              value={selected}
              onChange={(event) =>
                setSelected(event.currentTarget.selectedIndex)
              }
            >
              {options.map((label, index) => (
                <option key={index} value={index}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <p role="status" id={descriptionId}>
          {description} · <code>{passage.ref}</code>
        </p>
        {unavailable === passage ? (
          <p role="status">{t("brief.outcome.missing")}</p>
        ) : null}
        {expanded && hasDraft?.(passage) ? (
          <p>{t("brief.outcome.draft")}</p>
        ) : null}
        {expanded ? (
          <pre>
            {lines.map(({ text, number }) => (
              <span key={number}>
                <span aria-hidden="true">{number}</span>
                <code>{text}</code>
              </span>
            ))}
          </pre>
        ) : null}
      </div>
    </div>
  );
}
