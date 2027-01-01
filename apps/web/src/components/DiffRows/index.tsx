import clsx from "clsx";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { DIFF_LINE_SIGNS } from "@web/utils/diffTokens/consts";
import { OFF_TAB_ORDER } from "./consts";
import { DiffCodeText } from "./DiffCodeText";
import { SplitRows } from "./SplitRows";
import {
  type DiffRowsProps,
  DiffViews,
  LineStops,
  NumberCellStates,
} from "./types";
import { useLineStops } from "./useLineStops";
import {
  buildCodeIndentStyle,
  buildDiffRowKey,
  buildDiffRowKeys,
  buildLineStopLabel,
  getTokensMark,
  isFullWidthDiffRow,
} from "./utils";
import styles from "./DiffRows.module.scss";
import { DiffSides } from "types/comments";

const NO_ANCHOR_ATTRIBUTES: Record<`data-${string}`, string> = {};
const CODE_COLUMNS = 1;
const GUTTER_COLUMNS = 1;
const LINE_NUMBER_COLUMNS = 2;

export function DiffRows({
  rows,
  view = DiffViews.UNIFIED,
  pairs,
  tokensByRow,
  emphasisByRow,
  tokenStatus,
  gutterCell,
  seamCell,
  codeTrailer,
  lineNumberContent,
  underRow,
  rowAttributes,
  anchorAttributes = NO_ANCHOR_ATTRIBUTES,
  lineNumberAttributes = NO_ANCHOR_ATTRIBUTES,
  lineNumbers = true,
  fullRow,
  beforeRow,
  trailingRow,
}: DiffRowsProps) {
  const gutterColumns = gutterCell === undefined ? 0 : GUTTER_COLUMNS;
  const numberColumns = lineNumbers ? LINE_NUMBER_COLUMNS : 0;
  const columnCount = CODE_COLUMNS + gutterColumns + numberColumns;
  const lineStopsRef = useLineStops();
  const { t } = useTranslation();

  if (view === DiffViews.SPLIT) {
    return (
      <SplitRows
        anchorAttributes={anchorAttributes}
        bodyRef={lineStopsRef}
        lineNumberAttributes={lineNumberAttributes}
        codeTrailer={codeTrailer}
        lineNumberContent={lineNumberContent}
        gutterCell={gutterCell}
        seamCell={seamCell}
        pairs={pairs}
        rowAttributes={rowAttributes}
        rows={rows}
        tokensByRow={tokensByRow}
        emphasisByRow={emphasisByRow}
        tokenStatus={tokenStatus}
        underRow={underRow}
        fullRow={fullRow}
        beforeRow={beforeRow}
        trailingRow={trailingRow}
      />
    );
  }

  const keys = buildDiffRowKeys(rows);

  return (
    <tbody data-tokens={getTokensMark(tokenStatus)} ref={lineStopsRef}>
      {rows.map((row, index) => {
        const key = keys[index] ?? buildDiffRowKey(row, index);
        if (isFullWidthDiffRow(row)) {
          return (
            <Fragment key={key}>
              {beforeRow?.(row, index, columnCount)}
              <tr className={styles["line"]} data-line-kind={row.kind}>
                {fullRow?.(row, index, columnCount) ?? (
                  <td colSpan={columnCount}>{row.content}</td>
                )}
              </tr>
            </Fragment>
          );
        }
        const attributes = rowAttributes?.(row, index) ?? {};

        const oldContent = lineNumberContent?.(row, index, DiffSides.OLD);
        const newContent = lineNumberContent?.(row, index, DiffSides.NEW);
        const codeStyle = buildCodeIndentStyle(row.content);
        const label = attributes.focusable
          ? buildLineStopLabel(t, row)
          : undefined;

        return (
          <Fragment key={key}>
            {beforeRow?.(row, index, columnCount)}
            <tr
              aria-describedby={attributes.describedById}
              aria-disabled={attributes.disabled ? true : undefined}
              aria-label={label}
              aria-selected={attributes.selected}
              className={styles["line"]}
              data-commentable={attributes.commentable ? "" : undefined}
              data-line-kind={row.kind}
              data-line-origin={row.origin}
              data-line-stop={attributes.focusable ? LineStops.ROW : undefined}
              data-pick={attributes.pick}
              data-rev={attributes.revision}
              data-selected={attributes.selected ? "" : undefined}
              onKeyDown={attributes.onKeyDown}
              onMouseDown={attributes.onMouseDown}
              onMouseEnter={attributes.onMouseEnter}
              onMouseUp={attributes.onMouseUp}
              tabIndex={attributes.focusable ? OFF_TAB_ORDER : undefined}
            >
              {gutterCell?.(row, index)}
              {lineNumbers ? (
                <>
                  <td
                    {...lineNumberAttributes}
                    className={clsx(styles["lineNumber"], styles["oldNumber"])}
                    data-line-number=""
                    data-line-old={row.oldLine}
                    data-state={
                      oldContent ? NumberCellStates.COVERED : undefined
                    }
                  >
                    <span className={styles["digits"]}>
                      {row.oldLine ?? ""}
                      {oldContent}
                    </span>
                  </td>
                  <td
                    {...lineNumberAttributes}
                    className={styles["lineNumber"]}
                    data-line-number=""
                    data-line-new={row.newLine}
                    data-state={
                      newContent ? NumberCellStates.COVERED : undefined
                    }
                  >
                    <span className={styles["digits"]}>
                      {row.newLine ?? ""}
                      {newContent}
                    </span>
                  </td>
                </>
              ) : null}
              <td className={styles["code"]} style={codeStyle}>
                <span {...anchorAttributes} className={styles["sign"]}>
                  {DIFF_LINE_SIGNS[row.kind]}
                </span>
                <DiffCodeText
                  content={row.content}
                  emphasis={emphasisByRow?.get(index)}
                  tokens={tokensByRow?.get(index)}
                />
                {codeTrailer?.(row, index)}
              </td>
            </tr>
            {underRow?.(row, index, columnCount)}
          </Fragment>
        );
      })}
      {trailingRow?.(columnCount)}
    </tbody>
  );
}
