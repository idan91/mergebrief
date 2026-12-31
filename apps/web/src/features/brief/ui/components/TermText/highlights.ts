import { createContext } from "react";
import type { RevisionHighlights } from "brief-core/types";
import type { TermSource } from "./types";

export type TermHighlight = RevisionHighlights["ranges"][number];
export type TermHighlights = ReadonlyMap<TermSource, readonly TermHighlight[]>;
export const TermHighlightContext = createContext<TermHighlights>(new Map());
