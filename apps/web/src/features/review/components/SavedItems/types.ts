/** A change group on this page, as the saved list names it. */
export interface SavedGroup {
  id: string;
  name: string;
  /** Its number on this page, from 1. */
  ordinal: number;
  chunkCount: number;
}
