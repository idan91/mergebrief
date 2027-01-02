import type {
  ExplanationMode,
  ExplanationPolicyRoute,
} from "brief-core/explanation-policy";
import type { TranslationKey } from "i18n";
import type { Provider } from "types/generator-config";
import type { ValueOf } from "types/utils";

/** The two answers to which repositories explanations cover. */
export const RepositoryScopes = {
  ALL: "all",
  SELECTED: "selected",
} as const;
export type RepositoryScope = ValueOf<typeof RepositoryScopes>;

/** A route while it is being chosen: no provider yet, or a model still being typed. */
export interface RouteDraft extends Omit<ExplanationPolicyRoute, "provider"> {
  readonly provider: Provider | undefined;
}

/** What the form's controls hold. The repositories and the route stay while another choice hides them. */
export interface PolicyDraft {
  readonly mode: ExplanationMode;
  readonly allRepositories: boolean;
  readonly repositories: readonly string[];
  readonly followsGenerator: boolean;
  readonly route: RouteDraft;
}

/** What decides a draft beyond its own controls. */
export interface DraftContext {
  /** The brief generator can be read, so there is something to follow. */
  readonly hasGenerator: boolean;
  /** The repository search holds text that picked nothing. */
  readonly searching: boolean;
}

export interface NoteContext {
  /** The policy and the generator it follows are being read again. */
  readonly syncing: boolean;
  readonly problem: TranslationKey | undefined;
}
