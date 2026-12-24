import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { TermText } from "../../TermText";
import type { TermUses } from "../../TermText/types";
import styles from "./HowItWorks.module.scss";

export interface HowItWorksProps {
  /** The heading of the point this explains. */
  headingId: string;
  text: string;
  terms?: TermUses | undefined;
}

/** How the code does what the point says, folded until the reader asks. */
export function HowItWorks({ headingId, text, terms }: HowItWorksProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const textId = useId();
  const rotation = open ? IconRotations.HALF : IconRotations.NONE;

  return (
    <div className={styles["how"]}>
      <Button
        aria-controls={textId}
        aria-describedby={headingId}
        aria-expanded={open}
        className={styles["toggle"]}
        size={ButtonSizes.SM}
        variant="ghost"
        onClick={() => setOpen(!open)}
      >
        {t("brief.outcome.how")}
        <Icon name={IconNames.CARET_DOWN} rotation={rotation} />
      </Button>
      <p className={styles["text"]} hidden={!open} id={textId}>
        <TermText text={text} uses={terms} />
      </p>
    </div>
  );
}
