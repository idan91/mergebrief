import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { splitFilePath } from "../../utils";
import type { RailTarget } from "../types";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  type RevisionNarrativeSkipReason,
  RevisionNarrativeSkipReasons,
} from "brief-core/types";
import { Callout, type CalloutProps } from "@web/components/Callout";
import {
  bindComparisonCallout,
  type ComparisonCalloutContent,
  type ComparisonRun,
  type ComparisonSource,
} from "../../../../../model/comparison/runs";
import { type BriefChunk } from "../../../../../model/types";

import styles from "./ComparisonCallout.module.scss";
import type { TranslationKey } from "i18n";

const SKIP_REASON_KEYS: Record<RevisionNarrativeSkipReason, TranslationKey> = {
  [RevisionNarrativeSkipReasons.SPAN_TOO_LARGE]:
    "brief.diff.skipReasonSpanTooLarge",
  [RevisionNarrativeSkipReasons.DISABLED_BY_CONFIG]:
    "brief.diff.skipReasonDisabledByConfig",
};

export interface ComparisonCalloutProps {
  /** The rail element the callout anchors to. */
  anchor: Element;
  target?: RailTarget;
  descriptionId?: string;
  /** Hover left the rail + callout system; the parent unmounts. */
  onClose: CalloutProps["onClose"];
  run: ComparisonRun;
  chunk: BriefChunk;
  source: ComparisonSource;
  /**
   * When the Previous-Brief narrative was deliberately skipped, the reason,
   * conveyed as a distinct "skipped" state, not a failure.
   */
  skipReason: RevisionNarrativeSkipReason | null;
}

const EYEBROW_KEYS = {
  LAST_REVIEW: {
    REMOVED: "brief.diff.calloutRemovedSinceLastReview",
    NEW: "brief.diff.calloutNewSinceLastReview",
  },
  REVISION: {
    REMOVED: "brief.diff.calloutRemovedThisRevision",
    NEW: "brief.diff.calloutNewThisRevision",
  },
} as const;

function deriveEyebrowKey(runKind: string, sourceKind: string): TranslationKey {
  const bySource =
    sourceKind === "last-review"
      ? EYEBROW_KEYS.LAST_REVIEW
      : EYEBROW_KEYS.REVISION;
  return runKind === "removed" ? bySource.REMOVED : bySource.NEW;
}

export function ComparisonCallout({
  anchor,
  target,
  descriptionId,
  onClose,
  run,
  chunk,
  source,
  skipReason,
}: ComparisonCalloutProps) {
  const { t } = useTranslation();
  const { basename } = splitFilePath(run.file);
  const callout = bindComparisonCallout(run, chunk, source);
  const eyebrowKey = deriveEyebrowKey(run.kind, source.kind);
  const groupName = resolveCalloutGroup(t, callout);
  const summary = callout.available ? callout.summary : undefined;
  const change = (
    <span className={styles["change"]}>
      <span
        aria-hidden="true"
        className={styles["sign"]}
        data-kind={run.kind}
      />
      <span>{t(eyebrowKey)}</span>
    </span>
  );

  if (!summary) {
    let detail = t("brief.diff.summaryUnavailable");
    if (groupName) {
      detail = t("brief.diff.calloutIn", { group: groupName });
    } else if (source.kind === "last-review" && source.deltaSkipped) {
      detail = t("brief.changes.changesSummaryTooLargeLead");
    } else if (source.kind === "previous-brief" && skipReason) {
      detail = t(SKIP_REASON_KEYS[skipReason]);
    }
    return (
      <Callout
        anchor={anchor}
        onClose={onClose}
        placement="bottom-start"
        compact
        fit
      >
        <span id={descriptionId}>
          <Callout.Title>{change}</Callout.Title>
          <Callout.Body>{detail}</Callout.Body>
        </span>
      </Callout>
    );
  }

  return (
    <Callout anchor={anchor} onClose={onClose} placement="bottom-start">
      <span className={styles["revision"]} id={descriptionId}>
        <span className={styles["header"]}>
          {change}
          <bdi dir="ltr" className={styles["location"]}>
            {basename}
            {target ? <> · {target.location}</> : null}
          </bdi>
        </span>
        <span className={styles["summary"]}>
          <InlineCodeText text={summary} />
        </span>
        {callout.degraded ? (
          <Callout.Body>{t("brief.diff.spanSummaryUnavailable")}</Callout.Body>
        ) : null}
        {groupName ? (
          <span className={styles["group"]}>
            <Icon name={IconNames.ARROW_ELBOW_DOWN_RIGHT} size={IconSizes.MD} />
            <ScreenReaderOnly>
              {t("brief.diff.calloutIn", { group: groupName })}
            </ScreenReaderOnly>
            <span aria-hidden="true">
              <InlineCodeText text={groupName} />
            </span>
          </span>
        ) : null}
      </span>
    </Callout>
  );
}

function resolveCalloutGroup(
  t: TFunction,
  callout: ComparisonCalloutContent,
): string | undefined {
  if (callout.remainder) {
    return t("brief.unattributed.remainderTitle");
  }
  return callout.groupTitle;
}
