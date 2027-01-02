import { useTranslation } from "react-i18next";
import { useState } from "react";

import { Callout } from "@web/components/Callout";
import { PREVIEW_REST } from "@web/components/Callout/consts";
import { useCalloutRest } from "@web/components/Callout/useCalloutRest";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { GroupViewKinds } from "../../../../../model/utils/remainder";
import { getCategoryLabel } from "../../../../../model/utils/view-model";
import type { GroupView } from "../../../../../model/utils/view-model";
import { resolveGroupName } from "../../../../../model/utils/resolve-group-name";
import type { JumpFromSidebar } from "../types";
import styles from "./GroupLines.module.scss";

export interface GroupLinesProps {
  groups: GroupView[];
  activeGroupId: string | null;
  groupThreadCounts?: ReadonlyMap<string, number> | undefined;
  jumpToGroup: JumpFromSidebar;
}

interface CalloutState {
  groupId: string;
  anchor: HTMLElement;
}

/** One line per change group: the current one stays lit, hover names it. */
export function GroupLines({
  groups,
  activeGroupId,
  groupThreadCounts,
  jumpToGroup,
}: GroupLinesProps) {
  const { t } = useTranslation();
  const [callout, setCallout] = useState<CalloutState | undefined>(undefined);
  const rest = useCalloutRest(PREVIEW_REST);

  // Focus, blur, a click and a dismissal outrank a hover still counting:
  // its rest must not replace what they decided.
  const placeCallout = (next: CalloutState | undefined) => {
    rest.disarm();
    setCallout(next);
  };
  const dismissCalloutOf = (groupId: string) => {
    rest.disarm();
    setCallout((current) =>
      current?.groupId === groupId ? undefined : current,
    );
  };

  const calloutGroup = callout
    ? groups.find((group) => group.id === callout.groupId)
    : undefined;
  const calloutThreadCount =
    calloutGroup === undefined
      ? 0
      : (groupThreadCounts?.get(calloutGroup.id) ?? 0);

  const groupLabel = calloutGroup
    ? t("brief.toc.groupLabel", { index: calloutGroup.index + 1 })
    : undefined;

  return (
    <nav aria-label={t("brief.toc.ariaLabel")} className={styles["lines"]}>
      {groups.map((group) => {
        const threadCount = groupThreadCounts?.get(group.id) ?? 0;
        const current = group.id === activeGroupId;
        const threadsNote =
          threadCount > 0
            ? t("brief.toc.srThreads", { count: threadCount })
            : "";
        const name = `${resolveGroupName(t, group)}${threadsNote}`;
        return (
          // oxlint-disable-next-line house/no-raw-button -- mini-map tick with a pseudo-element hit area
          <button
            aria-current={current ? "true" : undefined}
            aria-label={name}
            className={styles["line"]}
            data-current={current ? "" : undefined}
            key={group.id}
            type="button"
            onBlur={() => placeCallout(undefined)}
            onClick={(event) => {
              rest.disarm();
              jumpToGroup(group.id, event);
            }}
            // Keyboard focus only: a tap focuses the line too, and a touch
            // gets no leave that would close what it opened.
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) {
                placeCallout({
                  groupId: group.id,
                  anchor: event.currentTarget,
                });
              }
            }}
            onPointerEnter={(event) => {
              const anchor = event.currentTarget;
              rest.arm(event, () => setCallout({ groupId: group.id, anchor }));
            }}
            onPointerLeave={rest.disarm}
          >
            {threadCount > 0 ? (
              <Icon
                className={styles["threads"]}
                name={IconNames.CHAT_FILL}
                size={IconSizes.SM}
              />
            ) : null}
          </button>
        );
      })}
      {callout && calloutGroup ? (
        // Keyed per line: a fresh hover system per anchor, so the previous
        // line's close never clears the next line's callout.
        <Callout
          anchor={callout.anchor}
          fit
          key={callout.groupId}
          placement="left"
          onClose={() => dismissCalloutOf(calloutGroup.id)}
        >
          <Callout.Eyebrow>
            {groupLabel} ·{" "}
            {calloutGroup.kind === GroupViewKinds.ATTRIBUTED
              ? getCategoryLabel(t, calloutGroup.group.dominantCategory)
              : t("brief.unattributed.label")}
          </Callout.Eyebrow>
          <Callout.Title clamp={2}>
            {resolveGroupName(t, calloutGroup)}
          </Callout.Title>
          {calloutThreadCount > 0 ? (
            <Callout.Context>
              {t("brief.toc.threadCount", { count: calloutThreadCount })}
            </Callout.Context>
          ) : null}
        </Callout>
      ) : null}
    </nav>
  );
}
