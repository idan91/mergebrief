import type { SpendView } from "contract";
import {
  readSpendBreakdown,
  utcDayBounds,
  type AppDatabase,
} from "persistence";
import { DailyCaps } from "types/instance-settings";
import type { Mutable } from "types/utils";
import type { SettingValuesSource } from "../../instance-settings/setting-values";

export interface ReadSpendDeps {
  readonly handle: AppDatabase;
  readonly settingValues: SettingValuesSource;
}

export async function readSpend(
  deps: ReadSpendDeps,
  now: Date,
): Promise<SpendView> {
  const day = utcDayBounds(now);
  const breakdown = await readSpendBreakdown(deps.handle, day);

  const view: Mutable<SpendView> = {
    startedRuns: breakdown.startedUnits,
    dayStartedAt: day.from.toISOString(),
    resetsAt: day.to.toISOString(),
  };
  const { dailyCap } = await deps.settingValues.read();
  if (dailyCap !== DailyCaps.UNLIMITED) {
    view.cap = dailyCap;
  }
  if (breakdown.largeRuns.runs > 0) {
    view.largeRuns = breakdown.largeRuns;
  }
  return view;
}
