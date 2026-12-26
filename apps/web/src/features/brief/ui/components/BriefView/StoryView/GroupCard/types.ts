import type { BriefChunk } from "../../../../../model/types";
import type {
  BriefViewModel,
  GroupView,
} from "../../../../../model/utils/view-model";

/** Focus returns to the opener when My review closes. */
export type AskQuestion = (groupId: string, opener: HTMLElement) => void;

export interface GroupCardProps {
  /** Set on the article so the story splitter can name it as its pane. */
  id?: string | undefined;
  group: GroupView;
  brief: { chunks: BriefChunk[] };
  model: BriefViewModel;
  jumpToChunk: (chunkId: string) => void;
  /**
   * Changed-since marker inputs, primitives so the memo boundary survives
   * parent re-renders. Marker renders iff the shortsha is present
   * (a checkpoint exists); count 0 = "unchanged since your last review".
   */
  sinceChangedFileCount?: number | undefined;
  sinceBaselineShortSha?: string | undefined;
  /** Opens the last-review comparison; route-owned, stable (memo boundary rides on it). */
  openComparison?: (() => void) | undefined;
  /** Opens My review at a question about this group; absent when plans cannot be saved. Stable. */
  askQuestion?: AskQuestion | undefined;
}
