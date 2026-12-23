import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedSmallerChange } from "types/combined";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { PassageLink } from "../../../PassageLink";
import { TermText } from "../../../TermText";
import type { TermUses } from "../../../TermText/types";
import styles from "./SmallerChange.module.scss";

export interface SmallerChangeProps {
  change: CombinedSmallerChange;
  terms?: TermUses | undefined;
  onOpenCode: () => boolean;
}

export function SmallerChange({
  change: { title, text, passage },
  terms,
  onOpenCode,
}: SmallerChangeProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [missed, setMissed] = useState(false);
  const label = passage.label ?? t(`brief.outcome.view.${passage.kind}`);

  return (
    <li className={styles["change"]}>
      <div className={styles["text"]}>
        <strong id={titleId}>
          <InlineCodeText text={title} />
        </strong>
        <p>
          <TermText text={text} uses={terms} />
        </p>
      </div>
      <PassageLink
        label={label}
        passage={passage}
        describedBy={titleId}
        onOpen={() => setMissed(!onOpenCode())}
      />
      <p className={styles["note"]} role="status">
        {missed ? t("brief.outcome.missing") : null}
      </p>
    </li>
  );
}
