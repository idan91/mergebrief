import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Menu } from "@web/components/Menu";
import { Skeleton } from "@web/components/Skeleton";
import type { InstanceConfigEntry } from "../../../types";
import type { SettingSaver } from "../setting-save/types";
import { ProviderMark } from "../ProviderMark";
import { LOADING_ROWS } from "./consts";
import { TrackerForm } from "./TrackerForm";
import { TrackerRow } from "./TrackerRow";
import { useTrackerListFacade } from "./useTrackerListFacade";
import styles from "./TrackerList.module.scss";

export interface TrackerListProps {
  /** The config file's siblingRepos row, which says whether the file turns it on. */
  siblingRepos: InstanceConfigEntry | undefined;
  /** The panel's one save, which asks for a sign-in or the host passphrase first where a write needs one. */
  saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read only then. */
  shown: boolean;
}

/**
 * The boards a brief reads ticket context from, one row each with its
 * provider's mark: Edit opens the tracker's form under its row, Remove
 * takes it out, and Add tracker opens a menu of kinds, then the chosen
 * kind's form under the list. One form is open at a time.
 */
export function TrackerList({ siblingRepos, saver, shown }: TrackerListProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const list = useTrackerListFacade({ siblingRepos, saver, shown });

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <div className={styles["intro"]}>
        <h2 className={styles["heading"]} id={headingId}>
          {t("instance.groups.trackers")}
        </h2>
        <p className={styles["note"]}>{t("instance.trackers.lead")}</p>
      </div>
      <div className={styles["listing"]}>
        {list.loading ? (
          <Skeleton
            className={styles["list"]}
            label={t("instance.trackers.loading")}
          >
            {LOADING_ROWS.map((row) => (
              <div key={row} className={styles["shape"]}>
                <Skeleton.Rectangle className={styles["shapeMark"]} />
                <div className={styles["shapeText"]}>
                  <Skeleton.Rectangle width="8rem" />
                  <Skeleton.Rectangle width="14rem" />
                </div>
              </div>
            ))}
          </Skeleton>
        ) : undefined}
        {list.failed ? (
          <div className={styles["failed"]} role="alert">
            <p className={styles["failedText"]}>
              {t("instance.trackers.loadFailed")}
            </p>
            <Button
              loading={list.retrying}
              size={ButtonSizes.SM}
              onClick={list.retry}
            >
              {t("instance.retry")}
            </Button>
          </div>
        ) : undefined}
        {list.empty ? (
          <p className={styles["empty"]}>{t("instance.trackers.empty")}</p>
        ) : undefined}
        {list.rows === undefined || list.empty ? undefined : (
          <ul className={styles["list"]}>
            {list.rows.map(
              ({ entry, row, editing, removing, formId, formLabel }) => (
                <TrackerRow
                  key={row.id}
                  busy={list.busy}
                  editing={editing}
                  formId={formId}
                  removing={removing}
                  view={row}
                  onEdit={(opener) => {
                    list.toggleEdit(entry.id, opener);
                  }}
                  onRemove={(opener) => {
                    list.remove(entry, opener);
                  }}
                >
                  <div
                    className={styles["rowForm"]}
                    hidden={!editing}
                    id={formId}
                  >
                    {editing ? (
                      <TrackerForm
                        busy={list.busy}
                        label={formLabel}
                        problem={list.problem}
                        saved={entry.tracker}
                        sending={list.sending}
                        onClose={list.cancel}
                        onSave={list.save}
                      />
                    ) : undefined}
                  </div>
                </TrackerRow>
              ),
            )}
          </ul>
        )}
        <p aria-live="polite" className={styles["saved"]} role="status">
          {list.savedLine}
        </p>
      </div>
      {list.listProblem === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(list.listProblem.key, list.listProblem.values)}
        </p>
      )}
      <div className={styles["add"]}>
        <Menu>
          <Menu.Trigger>
            <Button
              aria-describedby={list.addDescribedBy}
              disabled={list.full || list.loading || list.failed || list.busy}
              ref={list.addRef}
              size={ButtonSizes.SM}
            >
              {t("instance.trackers.add")}
              <Icon
                className={styles["addCaret"]}
                name={IconNames.CARET_DOWN}
                size={IconSizes.SM}
              />
            </Button>
          </Menu.Trigger>
          <Menu.Content>
            {list.addKinds.map((choice) => (
              <Menu.Item
                key={choice.kind}
                glyph={<ProviderMark name={choice.mark} />}
                unavailableReason={choice.unavailableReason}
                onSelect={() => {
                  list.startAdd(choice.kind);
                }}
              >
                {choice.name}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu>
        {list.full ? (
          <p className={styles["note"]} id={list.fullHintId}>
            {list.fullHint}
          </p>
        ) : undefined}
      </div>
      {list.adding === undefined ? undefined : (
        <div className={styles["card"]}>
          <TrackerForm
            key={list.adding.kind}
            busy={list.busy}
            label={list.adding.label}
            problem={list.problem}
            saved={list.adding.kind}
            sending={list.sending}
            titleMark={list.adding.mark}
            onClose={list.cancel}
            onSave={list.save}
          />
        </div>
      )}
      {list.siblingReposIdle ? (
        <p className={styles["note"]}>{t("instance.trackers.siblingIdle")}</p>
      ) : undefined}
    </section>
  );
}
