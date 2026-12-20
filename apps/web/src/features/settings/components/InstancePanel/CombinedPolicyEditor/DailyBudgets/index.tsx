import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { renderedLocale } from "@web/i18n/locale";
import { SCOPES, USAGE } from "../consts";
import type { PolicyDraft } from "../types";
import { BudgetRow } from "./BudgetRow";
import styles from "./DailyBudgets.module.scss";

const ADVANCED = SCOPES.filter((scope) => scope !== "instance");

export interface DailyBudgetsProps {
  daily: PolicyDraft["daily"];
  onChange: (daily: PolicyDraft["daily"]) => void;
  unpriced: boolean;
}

export function DailyBudgets({ daily, onChange, unpriced }: DailyBudgetsProps) {
  const { t, i18n } = useTranslation();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const { instance } = daily;
  const invalid = USAGE.some((field) => typeof instance[field] === "string");
  const same = SCOPES.every((scope) =>
    USAGE.every((field) => daily[scope][field] === instance[field]),
  );
  const cannotApply = invalid || same;
  const blocked = SCOPES.filter((scope) =>
    USAGE.some((field) => daily[scope][field] === 0),
  );
  const hiddenProblem =
    !expanded &&
    ADVANCED.some((scope) =>
      USAGE.some((field) => typeof daily[scope][field] === "string"),
    );
  const warning = blocked.length > 0;
  let status = same
    ? t("instance.combined.budgets.same")
    : t("instance.combined.budgets.different");
  if (blocked.length === SCOPES.length) {
    status = t("instance.combined.budgets.allBlocked");
  } else if (warning) {
    const names = blocked.map((scope) => t(`instance.combined.${scope}`));
    const locale = renderedLocale(i18n.resolvedLanguage);
    const budgets = new Intl.ListFormat(locale).format(names);
    status = t("instance.combined.budgets.blocked", { budgets });
  }

  function applyToAll() {
    onChange({
      ...daily,
      repository: instance,
      caller: instance,
      pullRequest: instance,
      provider: instance,
    });
  }

  return (
    <section className={styles["budgets"]}>
      <div className={styles["intro"]}>
        <h3>{t("instance.combined.daily")}</h3>
        <p>{t("instance.combined.budgets.rules")}</p>
        <p>
          {unpriced
            ? t("instance.combined.budgets.unpriced")
            : t("instance.combined.budgets.priced")}
        </p>
      </div>
      <BudgetRow
        scope="instance"
        limits={instance}
        onEdit={(limits) => onChange({ ...daily, instance: limits })}
      />
      <div className={styles["actions"]}>
        <Button
          className={styles["action"]}
          size={ButtonSizes.SM}
          disabled={cannotApply}
          onClick={applyToAll}
        >
          {t("instance.combined.budgets.apply")}
        </Button>
        <p role="status" data-warning={warning}>
          {status}{" "}
          {hiddenProblem
            ? t("instance.combined.budgets.checkAdvanced")
            : undefined}
        </p>
      </div>
      <Button
        className={styles["action"]}
        variant={ButtonVariants.GHOST}
        size={ButtonSizes.SM}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon
          name={IconNames.CARET_DOWN}
          rotation={rotation}
          size={IconSizes.MD}
        />
        {t("instance.combined.budgets.advanced")}
      </Button>
      <div id={panelId} hidden={!expanded}>
        {expanded
          ? ADVANCED.map((scope) => (
              <BudgetRow
                key={scope}
                scope={scope}
                limits={daily[scope]}
                onEdit={(limits) => onChange({ ...daily, [scope]: limits })}
              />
            ))
          : undefined}
      </div>
    </section>
  );
}
