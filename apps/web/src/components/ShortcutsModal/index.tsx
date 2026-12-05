import type { TranslationKey } from "i18n";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { writeSingleKeyShortcutsOn } from "@web/utils/single-key-shortcuts";
import { Checkbox } from "../Checkbox";
import { Kbd, KbdGroup } from "../Kbd";
import { REVIEW_MARK_ORDER, ReviewMarkLabelKeys } from "../ReviewMark/consts";
import { ReviewMarkGlyphs } from "../ReviewMark";
import { Modal } from "../Modal";
import styles from "./ShortcutsModal.module.scss";
import { useSingleKeyShortcutsOn } from "./useSingleKeyShortcutsOn";
import { isCharacterShortcut } from "./utils";

export interface ShortcutsModalProps {
  open: boolean;
  close: () => void;
  /** The screen's own bindings; the marks legend follows on every screen. */
  sections: readonly ShortcutSection[];
}

export interface ShortcutDefinition {
  keys: readonly string[];
  /** Catalog key for the binding's description. */
  descriptionKey: TranslationKey;
}

export interface ShortcutSection {
  id: string;
  headingKey: TranslationKey;
  shortcuts: ShortcutDefinition[];
}

export function ShortcutsModal({ open, close, sections }: ShortcutsModalProps) {
  const { t } = useTranslation();
  const singleKeysOn = useSingleKeyShortcutsOn();
  const hintId = useId();
  return (
    <Modal
      boxClassName={styles["box"]}
      close={close}
      instant
      labelledBy="shortcuts-modal-heading"
      open={open}
    >
      <Modal.Header
        close={close}
        id="shortcuts-modal-heading"
        title={t("brief.shortcuts.heading")}
      />
      <div className={styles["sections"]}>
        <div className={styles["preference"]}>
          <Checkbox
            checked={singleKeysOn}
            describedBy={hintId}
            onChange={writeSingleKeyShortcutsOn}
          >
            {t("brief.shortcuts.singleKeys")}
          </Checkbox>
          {/* What each state of the switch does, one line a state. */}
          <dl className={styles["states"]} id={hintId}>
            <div className={styles["state"]}>
              <dt>{t("brief.shortcuts.singleKeysOn")}</dt>
              <dd>{t("brief.shortcuts.singleKeysOnHint")}</dd>
            </div>
            <div className={styles["state"]}>
              <dt>{t("brief.shortcuts.singleKeysOff")}</dt>
              <dd>{t("brief.shortcuts.singleKeysOffHint")}</dd>
            </div>
          </dl>
        </div>
        {sections.map((section) => (
          <section key={section.id}>
            <h3 className={styles["sectionHeading"]}>
              {t(section.headingKey)}
            </h3>
            {/* Key→description pairs are a definition list; <div> inside <dl>
                is valid grouping markup and keeps the row layout untouched. */}
            <dl className={styles["list"]}>
              {section.shortcuts.map((shortcut) => {
                const off = !singleKeysOn && isCharacterShortcut(shortcut.keys);
                return (
                  <div
                    className={styles["row"]}
                    data-state={off ? "off" : undefined}
                    key={`${shortcut.descriptionKey}:${shortcut.keys.join("+")}`}
                  >
                    <dt>
                      <KbdGroup>
                        {shortcut.keys.map((key) => (
                          <Kbd inactive={off} key={key}>
                            {key}
                          </Kbd>
                        ))}
                      </KbdGroup>
                    </dt>
                    <dd>{t(shortcut.descriptionKey)}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
        <section>
          <h3 className={styles["sectionHeading"]}>
            {t("brief.shortcuts.sectionMarks")}
          </h3>
          <ul className={styles["marks"]}>
            {REVIEW_MARK_ORDER.map((state) => (
              <li className={styles["mark"]} data-mark={state} key={state}>
                {ReviewMarkGlyphs[state]}
                {t(ReviewMarkLabelKeys[state])}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  );
}
