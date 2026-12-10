import type { TranslationKey } from "i18n";

/** One host row as typed. The id keeps the row, and focus, through edits. */
export interface HostDraft {
  readonly id: string;
  readonly text: string;
}

/** What one host list calls itself, its rows and its buttons. */
export interface HostListCopy {
  readonly legend: TranslationKey;
  readonly hint: TranslationKey;
  /** A row's accessible name, by its place in the list. */
  readonly hostLabel: TranslationKey;
  /** A row's Remove, named by its place in the list. */
  readonly removeHost: TranslationKey;
  readonly addHost: TranslationKey;
}
