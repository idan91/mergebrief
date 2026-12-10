import type { SearchRowRun, SearchRowShared } from "../../types";
import { readRowKey } from "../../utils";
import { SearchRow } from "../Row";

export interface SearchRunProps<Row> {
  run: SearchRowRun<Row>;
  shared: SearchRowShared<Row>;
}

/**
 * One run of mounted rows. A group's rows sit in an element that carries the
 * group's name, so the name is heard however far its header has scrolled
 * out of the window.
 */
export function SearchRun<Row>({ run, shared }: SearchRunProps<Row>) {
  const rows = run.entries.map((entry) => (
    <SearchRow entry={entry} key={readRowKey(entry.row)} shared={shared} />
  ));

  if (run.group === undefined) {
    return rows;
  }
  return (
    <div aria-label={run.group} role="group">
      {rows}
    </div>
  );
}
