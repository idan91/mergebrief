import { useContext, useId, useState } from "react";
import { TermHighlightContext } from "../../../TermText/highlights";
import { useTranslation } from "react-i18next";
import type { ExplanationSmallerChange } from "types/explanation";

import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import { PassageLink } from "../../../PassageLink";
import { TermText } from "../../../TermText";
import type { TermUses } from "../../../TermText/types";
import styles from "./SmallerChange.module.scss";

export interface SmallerChangeProps {
  change: ExplanationSmallerChange;
  terms?: TermUses | undefined;
  /** The row shows its title alone until it is opened. */
  folds: boolean;
  onOpenCode: () => boolean;
}

export function SmallerChange({
  change,
  terms,
  folds,
  onOpenCode,
}: SmallerChangeProps) {
  const { t } = useTranslation();
  const hasHighlight = useContext(TermHighlightContext)
    .get(change)
    ?.some((range) => range.field === "text");
  const { passage } = change;
  const titleId = useId();
  const detailId = useId();
  const [open, setOpen] = useState(false);
  const [missed, setMissed] = useState(false);
  const label = passage.label ?? t(`brief.outcome.view.${passage.kind}`);
  const rotation = open ? IconRotations.NONE : IconRotations.THREE_QUARTERS;
  const name = (
    <span id={titleId}>
      <TermText source={change} field="title" />
    </span>
  );

  return (
    <li className={styles["change"]}>
      <strong>
        {folds ? (
          <RowButton
            variant={RowButtonVariants.ITEM}
            className={styles["toggle"]}
            aria-controls={detailId}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Icon
              name={IconNames.CARET_DOWN}
              rotation={rotation}
              size={IconSizes.SM}
            />
            {name}
            {!open && hasHighlight ? (
              <mark data-revision-highlight="">
                {t("brief.changes.highlightInside")}
              </mark>
            ) : null}
          </RowButton>
        ) : (
          name
        )}
      </strong>
      <div className={styles["detail"]} hidden={folds && !open} id={detailId}>
        <p className={styles["text"]}>
          <TermText source={change} field="text" uses={terms} />
        </p>
        <PassageLink
          label={label}
          passage={passage}
          describedBy={titleId}
          onOpen={() => setMissed(!onOpenCode())}
        />
        <p className={styles["note"]} role="status">
          {missed ? t("brief.outcome.missing") : null}
        </p>
      </div>
    </li>
  );
}
