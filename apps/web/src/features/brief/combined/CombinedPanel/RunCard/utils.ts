import type { TFunction } from "i18next";
import { RunPhases, type Run } from "../types";
import { formatElapsed } from "../utils";

export function describeRun(t: TFunction, run: Run, outdated: boolean) {
  switch (run.phase) {
    case RunPhases.RUNNING:
      return {
        heading: t(`combined.stage.${run.stage}`),
        detail: formatElapsed(t, run.elapsedMs) ?? t("combined.stage.continue"),
        action: undefined,
      };
    case RunPhases.FAILED:
      return {
        heading: t(`combined.failure.${run.failure}`),
        detail: t("combined.failure.continue"),
        action: t("combined.request.retry"),
      };
    case RunPhases.IDLE:
      return {
        heading: outdated
          ? t("combined.request.outdated")
          : t("combined.request.offer"),
        detail: t("combined.request.cost"),
        action: outdated
          ? t("combined.request.again")
          : t("combined.request.explain"),
      };
  }
}
