import {
  ExplanationModes,
  explanationPolicySchema,
  explanationRouteSchema,
  generatorRoute,
  type ExplanationPolicy,
  type ExplanationPolicyRoute,
} from "brief-core/explanation-policy";
import type { RepoView } from "contract";
import { matchesExplanationOrigin } from "generators/explanation-body";
import type { TranslationKey } from "i18n";
import type { TFunction } from "i18next";
import type { Provider } from "types/generator-config";

import type { InboxRepository } from "@web/features/inbox/types";
import type { StoredChoice } from "../GeneratorForm/types";
import { describeChoice, readEffectiveEffort } from "../GeneratorForm/utils";
import {
  ChangeMarks,
  type ReadBack,
  type ReadBackLine,
} from "../setting-save/types";
import type { StaleValues } from "../SaveOutcome";
import type { ParsedDraft } from "../value-save/types";
import type {
  DraftContext,
  NoteContext,
  PolicyDraft,
  RouteDraft,
  StalePolicies,
} from "./types";

/** The installed repositories, then those only a pull request's URL brought in; absent until the installed ones are read. */
export function listRepositoryChoices(
  installed: readonly RepoView[] | undefined,
  pulled: readonly InboxRepository[] = [],
): readonly RepoView[] | undefined {
  if (installed === undefined) {
    return undefined;
  }
  const known = new Set(installed.map((repo) => repo.repoId));
  const added = pulled.flatMap(({ repoId, repoSlug }) =>
    repoSlug === undefined || known.has(repoId)
      ? []
      : [{ repoId, fullName: repoSlug }],
  );
  return [...installed, ...added];
}

/** Where a route of its own starts: the generator's choice, with its default model named. */
export function toRouteDraft(generator: StoredChoice): RouteDraft {
  return (
    generatorRoute(generator) ?? {
      provider: generator?.provider,
      model: generator?.model ?? "",
      effort: readEffectiveEffort(generator?.effort),
    }
  );
}

export function toPolicyDraft(
  policy: ExplanationPolicy,
  inherited: RouteDraft,
): PolicyDraft {
  const { route, ...kept } = policy;
  return {
    ...kept,
    followsGenerator: route === undefined,
    route: route ?? inherited,
  };
}

function parseRoute(route: RouteDraft): ExplanationPolicyRoute | undefined {
  return explanationRouteSchema.safeParse(route).data;
}

export function isModelInvalid(draft: PolicyDraft): boolean {
  return (
    !draft.followsGenerator &&
    !explanationRouteSchema.shape.model.safeParse(draft.route.model).success
  );
}

/** The policy a draft would save. Off never waits on a choice the form no longer shows. */
export function parsePolicyDraft(
  draft: PolicyDraft,
): ParsedDraft<ExplanationPolicy> {
  const { followsGenerator, route: typed, ...kept } = draft;
  const route = followsGenerator ? undefined : parseRoute(typed);
  const off = draft.mode === ExplanationModes.OFF;
  const unfinished = !followsGenerator && route === undefined;
  if (unfinished && !off) {
    return { ok: false };
  }
  const parsed = explanationPolicySchema.safeParse(
    route === undefined ? kept : { ...kept, route },
  );
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}

/** The repositories are a set, so their order is no change. */
export function isSamePolicy(
  one: ExplanationPolicy,
  other: ExplanationPolicy,
): boolean {
  const listed = new Set(one.repositories);
  return (
    one.mode === other.mode &&
    one.allRepositories === other.allRepositories &&
    one.repositories.length === other.repositories.length &&
    other.repositories.every((id) => listed.has(id)) &&
    isSameRoute(one.route, other.route)
  );
}

function isSameRoute(
  one: ExplanationPolicyRoute | undefined,
  other: ExplanationPolicyRoute | undefined,
): boolean {
  return (
    one?.provider === other?.provider &&
    one?.model === other?.model &&
    one?.effort === other?.effort
  );
}

/** Why a draft cannot be saved, one reason at a time; absent when it can. */
export function findDraftProblem(
  draft: PolicyDraft,
  { hasGenerator, searching }: DraftContext,
): TranslationKey | undefined {
  if (draft.mode === ExplanationModes.OFF) {
    return undefined;
  }
  if (draft.followsGenerator && !hasGenerator) {
    return "instance.explanation.problem.noGenerator";
  }
  if (!parsePolicyDraft(draft).ok) {
    return "instance.explanation.problem.route";
  }
  if (draft.allRepositories) {
    return undefined;
  }
  if (searching) {
    return "instance.explanation.problem.searching";
  }
  return draft.repositories.length === 0
    ? "instance.explanation.problem.noRepository"
    : undefined;
}

/** The line beside Save: why it is off, or what one explanation costs. */
export function findNote(
  draft: PolicyDraft,
  { syncing, problem }: NoteContext,
): TranslationKey | undefined {
  if (syncing) {
    return "instance.explanation.loading";
  }
  if (problem !== undefined) {
    return problem;
  }
  return draft.mode === ExplanationModes.OFF
    ? undefined
    : "instance.explanation.runNote";
}

/** Whether a provider is reached at an address of the host's own, where explanations are never sent. */
export function needsCustomAddress(
  provider: Provider | undefined,
  address: string | undefined,
): boolean {
  if (provider === undefined || address === undefined) {
    return false;
  }
  const origin = URL.parse(address)?.origin;
  return origin === undefined || !matchesExplanationOrigin(provider, origin);
}

/** Which model writes explanations, in one sentence. */
export function describeModel(
  t: TFunction,
  followsGenerator: boolean,
  generator: StoredChoice,
): string {
  if (!followsGenerator) {
    return t("instance.explanation.model.own");
  }
  return generator === undefined
    ? t("instance.explanation.model.briefUnread")
    : t("instance.explanation.model.brief", {
        choice: describeChoice(t, generator),
      });
}

/** A policy in words, for the lines that name a change. */
export function describePolicy(
  t: TFunction,
  policy: ExplanationPolicy,
  generator: StoredChoice,
): string {
  if (policy.mode === ExplanationModes.OFF) {
    return t("instance.explanation.describe.off");
  }
  const repositories = policy.allRepositories
    ? t("instance.explanation.describe.allRepositories")
    : t("instance.explanation.describe.repositories", {
        count: policy.repositories.length,
      });
  const recipient = describeChoice(t, policy.route ?? generator);
  return policy.mode === ExplanationModes.AUTOMATIC
    ? t("instance.explanation.describe.automatic", { repositories, recipient })
    : t("instance.explanation.describe.onDemand", { repositories, recipient });
}

function listCovered(policy: ExplanationPolicy): readonly string[] {
  const named = policy.mode !== ExplanationModes.OFF && !policy.allRepositories;
  return named ? policy.repositories : [];
}

/** Each repository a save adds to the list or takes off it; absent when the list does not move. */
export function describeRepositoryChange(
  t: TFunction,
  from: ExplanationPolicy,
  to: ExplanationPolicy,
  nameRepository: (repoId: string) => string,
): ReadBack | undefined {
  const before = listCovered(from);
  const after = listCovered(to);
  const added = after.filter((repoId) => !before.includes(repoId));
  const removed = before.filter((repoId) => !after.includes(repoId));
  const lines: ReadBackLine[] = [
    ...added.map((repoId) => ({
      id: `added:${repoId}`,
      text: nameRepository(repoId),
      mark: ChangeMarks.NEW,
    })),
    ...removed.map((repoId) => ({
      id: `removed:${repoId}`,
      text: nameRepository(repoId),
      mark: ChangeMarks.REMOVED,
    })),
  ];
  return lines.length === 0
    ? undefined
    : { lead: t("instance.explanation.changes"), lines };
}

/** Both policies of a save refused as stale, and what saving the form's own would change. */
export function describeStale(
  t: TFunction,
  { theirs, mine, generator, nameRepository }: StalePolicies,
): StaleValues {
  return {
    theirs: describePolicy(t, theirs, generator),
    mine: describePolicy(t, mine, generator),
    detail: describeRepositoryChange(t, theirs, mine, nameRepository),
  };
}
