import type { TableVisual } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { useVisualTableFacade } from "./useVisualTableFacade";
import styles from "./VisualTable.module.scss";

export interface VisualTableProps {
  table: TableVisual;
  literalValues?: boolean;
}

export function VisualTable({ table, literalValues }: VisualTableProps) {
  const { caption, columns, rows } = table;
  const { scrollerRef, scrollable } = useVisualTableFacade();
  const region = scrollable ? "region" : undefined;

  return (
    <div
      ref={scrollerRef}
      className={styles["scroller"]}
      role={region}
      aria-label={scrollable ? caption : undefined}
      tabIndex={scrollable ? 0 : undefined}
    >
      <table aria-label={caption}>
        <thead>
          <tr>
            {columns.map((label, index) => (
              <th key={index} scope="col">
                <InlineCodeText text={label} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name = "", ...cells], row) => (
            <tr key={row}>
              <th scope="row">
                <InlineCodeText text={name} />
              </th>
              {cells.map((cell, index) => (
                <td key={index}>
                  {literalValues ? cell : <InlineCodeText text={cell} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
