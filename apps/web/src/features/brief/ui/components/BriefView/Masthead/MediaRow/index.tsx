import { useState } from "react";
import { useTranslation } from "react-i18next";

import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { renderedLocale } from "@web/i18n/locale";
import type { HeldFocus } from "../types";
import { useTakeFocus } from "../useTakeFocus";
import { TileRow } from "../MediaStrip/TileRow";
import type { MediaGallery } from "../MediaStrip/types";
import { describeStripCounts } from "../MediaStrip/utils";

export interface MediaRowProps {
  gallery: MediaGallery;
  heldFocus: HeldFocus;
}

/** The description's Media as one fold row, for a page an explanation leads. */
export function MediaRow({ gallery, heldFocus }: MediaRowProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggleId = useTakeFocus(heldFocus);
  const locale = renderedLocale(i18n.resolvedLanguage);
  const counts = describeStripCounts(t, gallery.entries, locale);

  return (
    <CollapsibleBar
      headingLevel={BarHeadingLevels.H2}
      open={open}
      summary={counts}
      toggleId={toggleId}
      title={
        <>
          <Icon name={IconNames.FILM_STRIP} size={IconSizes.LG} />
          {t("brief.media.title")}
        </>
      }
      onToggle={() => setOpen(!open)}
    >
      <TileRow gallery={gallery} />
    </CollapsibleBar>
  );
}
