import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedOutcome } from "types/combined";
import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import styles from "./OutcomeExample.module.scss";

export interface OutcomeExampleProps {
  title: string;
  table: NonNullable<CombinedOutcome["table"]>;
}

export function OutcomeExample({ title, table }: OutcomeExampleProps) {
  const { t } = useTranslation();
  const phone = useMobileViewport();
  const id = useId();
  const [choice, setChoice] = useState<boolean>();
  const expanded = choice ?? !phone;
  const rotation = expanded ? IconRotations.NONE : IconRotations.THREE_QUARTERS;
  const [labels = [], ...rows] = table;
  const [condition = "", ...results] = labels;

  function dismissTable(event: KeyboardEvent<HTMLButtonElement>) {
    if (!expanded || event.key !== "Escape") {
      return;
    }
    event.stopPropagation();
    setChoice(false);
    event.currentTarget.focus();
  }

  return (
    <div className={styles["example"]}>
      <Button
        size={ButtonSizes.SM}
        variant={ButtonVariants.GHOST}
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setChoice(!expanded)}
        onKeyDown={dismissTable}
      >
        <Icon
          name={IconNames.CARET_DOWN}
          rotation={rotation}
          size={IconSizes.SM}
        />
        {t("brief.outcome.example", { condition })}
      </Button>
      <div id={id}>
        {expanded ? (
          <table aria-label={title}>
            <thead>
              <tr>
                {labels.map((label, index) => (
                  <th key={index} scope="col">
                    <InlineCodeText text={label} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([name = "", ...cells], row) => (
                <tr key={row}>
                  <th scope="row">
                    <InlineCodeText text={name} />
                  </th>
                  {cells.map((cell, index) => (
                    <td key={index}>
                      <InlineCodeText text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <dl>
            {rows.map(([name = "", ...cells], row) => (
              <div key={row}>
                <dt>
                  <InlineCodeText text={name} />
                </dt>
                {cells.map((cell, index) => (
                  <dd key={index}>
                    <strong>{results[index]}</strong>{" "}
                    <InlineCodeText text={cell} />
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
