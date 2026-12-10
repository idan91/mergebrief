import { ReviewBotNames } from "i18n";
import { useTranslation } from "react-i18next";

import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { BOT_ORDER } from "../../consts";
import type { ConditionValues } from "../../types";
import { BOT_OFF } from "./consts";
import { chooseBotVerdict, listBotChoices } from "./utils";
import styles from "./BotsEditor.module.scss";

export interface BotsEditorProps {
  bots: ConditionValues["bots"];
  onChange: (bots: ConditionValues["bots"]) => void;
}

/** Each review bot with the verdict a push waits for, under the line that says every bot switched on must give it. */
export function BotsEditor({ bots, onChange }: BotsEditorProps) {
  const { t } = useTranslation();

  return (
    <div className={styles["bots"]}>
      <p className={styles["lead"]}>
        {t("instance.triggerConditions.editor.botsAll")}
      </p>
      {BOT_ORDER.map((bot) => (
        <SegmentedControl
          key={bot}
          className={styles["bot"]}
          density={SegmentedDensities.FIELD}
          legend={ReviewBotNames[bot]}
          name={`bot-${bot}`}
          options={listBotChoices(t, bot)}
          showLegend
          value={bots[bot] ?? BOT_OFF}
          onChange={(choice) => {
            onChange(chooseBotVerdict(bots, bot, choice));
          }}
        />
      ))}
      <p className={styles["hint"]}>
        {t("instance.triggerConditions.editor.botsHint")}
      </p>
    </div>
  );
}
