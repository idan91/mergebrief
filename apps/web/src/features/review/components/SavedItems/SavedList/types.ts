export interface SavedItemView {
  id: string;
  /** Undefined where this screen has no title for the change. */
  title: string | undefined;
  /** What stands in for the title, and for the note in the Remove button's name. */
  missing: string;
  /** A point of the explanation, rather than a change group. */
  isOutcome: boolean;
  /** The change group's number on this page. */
  ordinal: number | undefined;
  facts: string;
  changed: boolean;
  note: string | undefined;
}
