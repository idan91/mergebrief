import { BarGroup } from "@web/components/CollapsibleBar/BarGroup";
import type { Brief } from "../../../../../model/types";
import type { RepoConfigContext } from "../../../../../model/utils/repo-config";
import type { BriefViewModel } from "../../../../../model/utils/view-model";
import { GeneratedBar } from "../GeneratedBar";
import { SplitBar } from "../SplitBar";
import type { ConcernShare } from "../types";
import { hasConcernSplit } from "../utils";
import styles from "./FactBars.module.scss";

export interface FactBarsProps {
  brief: Brief;
  model: BriefViewModel;
  repoConfig?: RepoConfigContext | null | undefined;
  shares: readonly ConcernShare[];
}

/** The stats card's facts as rows, for pages too narrow to stand it beside the Overview. */
export function FactBars({ brief, model, repoConfig, shares }: FactBarsProps) {
  return (
    <BarGroup className={styles["facts"]} testId="masthead-facts">
      <div className={styles["generatedRow"]}>
        <GeneratedBar brief={brief} model={model} repoConfig={repoConfig} />
      </div>
      {hasConcernSplit(shares) ? (
        <div className={styles["splitRow"]}>
          <SplitBar shares={shares} inline />
        </div>
      ) : null}
    </BarGroup>
  );
}
