import { useMemo, type CSSProperties } from "react";

import { DiffRows } from "@web/components/DiffRows";
import { DiffHead } from "@web/components/DiffRows/DiffHead";
import { computeIntraLineEmphasis } from "@web/components/DiffRows/diffPairedTokens";
import { pairSplitRows } from "@web/components/DiffRows/pairSplitRows";
import {
  DiffViews,
  type DiffView,
  type SplitRow,
} from "@web/components/DiffRows/types";
import { hasPairedSides } from "@web/components/DiffRows/utils";
import { useSnippetTokens } from "@web/hooks/useSnippetTokens";
import { useTokenPlan } from "@web/hooks/useTokenPlan";
import { ChunkTokenStatuses, TokenizeModes } from "@web/utils/diffTokens/types";
import { buildSnippetKey } from "@web/utils/diffTokens/utils";
import type { ChangedFile } from "../../../changed-files/types";
import { reserveOnScreenHeight } from "./utils";
import styles from "./FileDiff.module.scss";

export interface FileDiffProps {
  file: ChangedFile;
  /** False holds the rows plain, so a diff the reader has not reached costs no tokens. */
  colour: boolean;
  /** The view the list draws; a file with one side reads unified under either. */
  view: DiffView;
}

interface FileDiffStyle extends CSSProperties {
  "--file-diff-rows": number;
}

const NO_PAIRS: SplitRow[] = [];

/** One file's diff as a table, coloured by the app's own worker once `colour` allows. */
export function FileDiff({ file, colour, view }: FileDiffProps) {
  const plan = useTokenPlan();
  const snippetKey = useMemo(
    () => buildSnippetKey(file.path, file.rows),
    [file],
  );
  const tokens = useSnippetTokens({
    briefKey: plan.briefKey,
    snippetKey,
    filePath: file.path,
    rows: file.rows,
    admitted: plan.admitted,
    // Whole-PR rows arrive as a real unified diff, hunk headers included.
    mode: TokenizeModes.HUNK,
    enabled: colour,
  });
  const tokensByRow =
    tokens.status === ChunkTokenStatuses.READY ? tokens.tokensByRow : undefined;
  const tokensPending = tokens.status === ChunkTokenStatuses.PENDING;
  const split = view === DiffViews.SPLIT && hasPairedSides(file.rows);
  const resolvedView = split ? DiffViews.SPLIT : DiffViews.UNIFIED;
  // Unified pairs the same rows for its changed characters without drawing
  // them paired; a plain unified diff pairs nothing.
  const pairsNeeded = split || tokensByRow !== undefined;
  const pairs = useMemo(
    () => (pairsNeeded ? pairSplitRows(file.rows) : NO_PAIRS),
    [pairsNeeded, file.rows],
  );
  const emphasisByRow = useMemo(
    () => computeIntraLineEmphasis(pairs, tokensByRow),
    [pairs, tokensByRow],
  );
  const style: FileDiffStyle = {
    "--file-diff-rows": split ? pairs.length : file.rows.length,
  };

  return (
    // Chromium makes a scroller with no focusable child a Tab stop while it
    // overflows. A diff not yet painted reads as overflowing, takes focus, then
    // paints, stops overflowing and drops that focus to the body.
    <div
      className={styles["scroller"]}
      ref={reserveOnScreenHeight}
      style={style}
      tabIndex={-1}
    >
      <table
        className={styles["table"]}
        data-state={tokensPending ? "pending" : undefined}
        data-view={resolvedView}
      >
        <DiffHead file={file.path} split={split} />
        <DiffRows
          emphasisByRow={emphasisByRow}
          pairs={pairs}
          rows={file.rows}
          tokensByRow={tokensByRow}
          tokensPending={tokensPending}
          view={resolvedView}
        />
      </table>
    </div>
  );
}
