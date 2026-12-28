import type { TFunction } from "i18next";
import { RunPhases, type Run } from "../types";
import { formatElapsed } from "../utils";

export interface RunDescription {
  readonly heading: string;
  readonly detail: string;
  readonly action: string | undefined;
}

export function describeRun(
  t: TFunction,
  run: Run,
  outdated: boolean,
): RunDescription {
  switch (run.phase) {
    case RunPhases.RUNNING:
      return {
        heading: t(`explanation.stage.${run.stage}`),
        detail:
          formatElapsed(t, run.elapsedMs) ?? t("explanation.stage.continue"),
        action: undefined,
      };
    case RunPhases.FAILED:
      return {
        heading: t(`explanation.failure.${run.failure}`),
        detail: t("explanation.failure.continue"),
        action: t("explanation.request.retry"),
      };
    case RunPhases.IDLE:
      return {
        heading: outdated
          ? t("explanation.request.outdated")
          : t("explanation.request.offer"),
        detail: t("explanation.request.cost"),
        action: outdated
          ? t("explanation.request.again")
          : t("explanation.request.explain"),
      };
  }
}
