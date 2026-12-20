import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { OutcomeComparison } from "../types";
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
  examples: readonly OutcomeComparison[];
}

export function OutcomeExample({ title, examples }: OutcomeExampleProps) {
  const { t } = useTranslation();
  const phone = useMobileViewport();
  const id = useId();
  const [choice, setChoice] = useState<boolean>();
  const expanded = choice ?? !phone;
  const rotation = expanded ? IconRotations.NONE : IconRotations.THREE_QUARTERS;
  const [selected, setSelected] = useState(0);
  const example = examples[selected] ?? examples[0];
  if (!example) {
    return null;
  }
  const [labels = [], ...rows] = example.table;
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
      {examples.length > 1 ? (
        <select
          aria-label={t("brief.outcome.comparisonFor", { title })}
          value={selected}
          onChange={(event) => setSelected(event.currentTarget.selectedIndex)}
        >
          {examples.map(({ label }, index) => (
            <option key={index} value={index}>
              {label}
            </option>
          ))}
        </select>
      ) : null}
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
