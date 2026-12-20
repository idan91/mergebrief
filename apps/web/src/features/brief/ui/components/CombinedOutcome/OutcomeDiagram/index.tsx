import { useId } from "react";
import type { CombinedPassage } from "types/combined";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import type { OutcomeRelationship } from "../types";
import styles from "./OutcomeDiagram.module.scss";

export interface OutcomeDiagramProps {
  diagram: OutcomeRelationship;
  onOpenCode: (passage: CombinedPassage) => void;
}

export function OutcomeDiagram({ diagram, onOpenCode }: OutcomeDiagramProps) {
  const caption = useId();
  return (
    <figure className={styles["diagram"]} aria-labelledby={caption}>
      <figcaption id={caption}>
        <InlineCodeText text={diagram.caption} />
      </figcaption>
      <ol>
        {diagram.steps.map(({ label, passage }, index) => (
          <li key={index}>
            {index > 0 ? (
              <Icon
                name={IconNames.ARROW_UP}
                rotation={IconRotations.QUARTER}
                size={IconSizes.MD}
              />
            ) : null}
            <Button
              id={`${caption}-${index}`}
              size={ButtonSizes.SM}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                onOpenCode(passage);
              }}
            >
              {label}
            </Button>
          </li>
        ))}
      </ol>
    </figure>
  );
}
