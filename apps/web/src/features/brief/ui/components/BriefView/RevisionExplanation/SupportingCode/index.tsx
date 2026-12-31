import {
  Fragment,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import type { RevisionEffect } from "brief-core/types";
import { Button, ButtonSizes } from "@web/components/Button";
import { useFileRows } from "../../../../../model/file-rows/useFileRows";
import type { ComparisonQuery } from "../../../../../model/comparison/comparison-query";
import type { RevisionPresentation } from "../../../../../model/comparison/revision-explanation";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import { CodeSnippet } from "../../../CodeSnippet";
import { DisclosureButton } from "../../../DisclosureButton";
import { markComparison } from "../../comparison/useRevisionTiming";
import { CHANGE_RETURN_ATTRIBUTE } from "@web/utils/review-return";
import { disabledComparisonQuery } from "../../utils";
import {
  buildEvidenceSnippets,
  type EvidenceReview,
  readEvidence,
} from "./utils";
import styles from "./SupportingCode.module.scss";

export interface SupportingCodeProps {
  review?: EvidenceReview | undefined;
  query: ComparisonQuery<string> | undefined;
  view: RevisionPresentation;
  effect: RevisionEffect;
  headingId: string;
}

export function SupportingCode({
  query,
  view,
  effect,
  review,
  headingId,
}: SupportingCodeProps) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const full = useFileRows();
  const enabled = Boolean(query && query.enabled !== false);
  const descriptor = query ?? disabledComparisonQuery<string>("support");
  const span = useQuery({ ...descriptor, enabled: open && enabled });
  const { narrative, delta } = view;
  const patch = query && enabled ? span.data : undefined;
  const ready = open && (!query || Boolean(patch));
  const chunks = review?.chunks;
  const marks = review?.marks;
  const readSpan = review?.readSpan;
  const rows = useMemo(() => {
    if (!ready) {
      return [];
    }
    const source = chunks ? { chunks, marks, readSpan } : undefined;
    return readEvidence({ narrative, delta }, effect, patch, full, source);
  }, [ready, narrative, delta, effect, patch, full, chunks, marks, readSpan]);
  const evidence = JSON.stringify([
    view.selectionKey,
    query?.queryKey,
    view.delta?.baselineSha,
    view.narrative?.prevHeadSha,
    view.delta?.headSha ?? view.narrative?.headSha,
    view.effects.indexOf(effect),
    effect.related,
    effect.support,
  ]);
  const snippets = useMemo(
    () => buildEvidenceSnippets(rows, chunks, full, evidence),
    [rows, chunks, full, evidence],
  );
  const expected = effect.support.length + (effect.related ? 2 : 0);
  const awaitingCaller =
    effect.related &&
    full === undefined &&
    rows.length === effect.support.length;
  const awaitingMarks = !query && narrative && review?.marksPending;
  const pending =
    awaitingMarks || (enabled && (span.isLoading || awaitingCaller));
  const reported = useRef(false);
  useEffect(() => {
    if (!open) {
      reported.current = false;
      return;
    }
    if (!pending && !reported.current) {
      reported.current = true;
      markComparison("evidence.ready", { complete: rows.length === expected });
    }
  }, [open, pending, rows.length, expected]);
  const labels = {
    related: t("brief.changes.relatedCode"),
    old: t("brief.changes.before"),
    new: t("brief.changes.after"),
  };
  function handleEscape(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }
  function close() {
    setOpen(false);
    opener.current?.focus();
  }
  return (
    <div className={styles["support"]} data-revision-evidence={evidence}>
      <DisclosureButton
        ref={opener}
        onKeyDown={handleEscape}
        headingId={headingId}
        expanded={open}
        panelId={id}
        onToggle={() => {
          if (!open) {
            markComparison("evidence.open", {
              related: Boolean(effect.related),
            });
          }
          setOpen(!open);
        }}
      >
        {t("brief.changes.supportingCode")}
      </DisclosureButton>
      <div id={id} hidden={!open} className={styles["panel"]}>
        {open && rows.length < expected ? (
          <p role="status">
            {pending
              ? t("brief.changes.loadingCode")
              : t("brief.changes.missingCode")}
          </p>
        ) : null}
        {snippets.map(({ path, startLine, side, lines, jumps }, index) => {
          const snippetKey = `${side}:${path}:${startLine}`;
          const numbered = jumps.length > 1;
          const description = `${id}-location-${index}`;
          const [first] = jumps;
          return (
            <Fragment key={snippetKey}>
              <CodeSnippet
                showFullPath
                path={path}
                startLine={startLine}
                label={t("brief.outcome.snippetOf", { path })}
                notes={[labels[side]]}
                side={side}
                lines={lines}
              />
              {!numbered && first ? (
                <span hidden id={description}>
                  {first.location}
                </span>
              ) : null}
              {numbered ? (
                <span className={styles["jumpLabel"]}>
                  {t("brief.changes.showInFull")}
                </span>
              ) : null}
              {review &&
                jumps.map(({ target, returnKey, location: destination }) => (
                  <Button
                    key={returnKey}
                    aria-label={
                      numbered
                        ? t("brief.changes.showInFullAria", {
                            file: destination,
                          })
                        : undefined
                    }
                    {...{ [CHANGE_RETURN_ATTRIBUTE]: returnKey }}
                    size={ButtonSizes.SM}
                    className={styles["action"]}
                    aria-describedby={numbered ? undefined : description}
                    onKeyDown={handleEscape}
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      review.open(
                        target,
                        effect.text ||
                          view.lead ||
                          t("brief.changes.supportingCode"),
                      );
                    }}
                  >
                    {numbered
                      ? target.startLine
                      : t("brief.changes.showInFull")}
                    <Icon
                      name={IconNames.ARROW_UP}
                      rotation={IconRotations.QUARTER}
                      size={IconSizes.MD}
                    />
                  </Button>
                ))}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
