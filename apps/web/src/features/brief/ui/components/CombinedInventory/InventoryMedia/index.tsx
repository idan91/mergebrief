import { useTranslation } from "react-i18next";

import { LinkButton } from "@web/components/LinkButton";
import type { Brief } from "../../../../model/types";
import type { MediaGallery } from "../../BriefView/Masthead/MediaStrip/types";
import { readOpenLabel } from "../../BriefView/Masthead/MediaStrip/utils";
import { deriveSummaryLayout } from "../../BriefView/Masthead/Summary/utils";
import styles from "./InventoryMedia.module.scss";

export interface InventoryMediaProps {
  brief: Brief;
  gallery: Pick<MediaGallery, "entries" | "lightbox">;
}

export function InventoryMedia({ brief, gallery }: InventoryMediaProps) {
  const { t } = useTranslation();
  const { lightbox, entries } = gallery;
  const permitted = entries.filter((entry) => lightbox.hasMedia(entry.key));
  const { placed } = deriveSummaryLayout(brief, permitted);
  const links = [...placed.beforeLede, ...placed.afterLede].map((entry) => ({
    key: entry.key,
    label: readOpenLabel(t, entry),
  }));
  if (placed.pointer) {
    links.push({
      key: placed.pointer.firstItemKey,
      label: placed.pointer.label,
    });
  }
  if (links.length === 0) {
    return null;
  }

  const source =
    brief.index === undefined
      ? t("brief.masthead.originalDescription")
      : t("brief.inventory.description", { index: brief.index });
  return (
    <div className={styles["media"]}>
      <span>{source}</span>
      {links.map(({ key, label }) => (
        <LinkButton
          key={key}
          aria-haspopup="dialog"
          className={styles["link"]}
          onClick={(event) => {
            if (lightbox.hasMedia(key)) {
              lightbox.openMedia(key, event.currentTarget);
            }
          }}
        >
          {label}
        </LinkButton>
      ))}
    </div>
  );
}
