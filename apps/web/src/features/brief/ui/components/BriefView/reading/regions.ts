// Which page regions are visible derives from the two reading modes, Scope
// (Full/Changes) and Focus (on/off), in one place. No per-region ad-hoc
// gating conditions may exist outside this derivation.
import type { ViewParam } from "../../../../model/comparison/compare-state";

export interface ReadingModes {
  /** The URL `view` param. */
  scope: ViewParam;
  focus: boolean;
}

/** One flag per page region. */
export interface VisibleRegions {
  /** The brief title and private review. */
  summary: boolean;
  /** The whole-brief explanation and intent. */
  overview: boolean;
  toolbar: boolean;
  stickyGroupTitle: boolean;
  /** Renders in the summary's masthead, so it is never true without summary. */
  conversation: boolean;
  sidebar: boolean;
  /** The carried-forward review bar. */
  carryOver: boolean;
  /** The phone's bottom bar; CSS shows it only at the mobile breakpoint. */
  phoneBar: boolean;
  /** The sideways phone's one row; CSS shows it only on a phone held sideways. */
  landscapeRow: boolean;
}

/** Changes keeps navigation available while the story controls are hidden. */
export function deriveVisibleRegions(modes: ReadingModes): VisibleRegions {
  if (modes.focus) {
    return {
      summary: false,
      overview: false,
      toolbar: false,
      stickyGroupTitle: false,
      conversation: false,
      sidebar: false,
      carryOver: false,
      phoneBar: false,
      landscapeRow: false,
    };
  }
  if (modes.scope === "changes") {
    return {
      summary: true,
      overview: false,
      toolbar: false,
      stickyGroupTitle: false,
      conversation: false,
      sidebar: true,
      carryOver: true,
      phoneBar: true,
      landscapeRow: true,
    };
  }
  return {
    summary: true,
    overview: true,
    toolbar: true,
    stickyGroupTitle: true,
    conversation: true,
    sidebar: true,
    carryOver: true,
    phoneBar: true,
    landscapeRow: true,
  };
}
