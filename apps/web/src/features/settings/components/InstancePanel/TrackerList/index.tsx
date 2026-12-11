import { useId } from "react";
import { Trans, useTranslation } from "react-i18next";
import { InstanceConfigKeys } from "types";

import { Button, ButtonSizes } from "@web/components/Button";
import { Skeleton } from "@web/components/Skeleton";
import type { InstanceConfigEntry } from "../../../types";
import { ConfigRow } from "../ConfigRow";
import type { SettingSaver } from "../setting-save/types";
import { LOADING_ROWS } from "./consts";
import { TrackerForm } from "./TrackerForm";
import { TrackerRow } from "./TrackerRow";
import { TrackerFormModes } from "./types";
import { useTrackerListFacade } from "./useTrackerListFacade";
import styles from "./TrackerList.module.scss";

export interface TrackerListProps {
  /** The trackers key as the config read holds it, for the file line it left behind. */
  trackers: InstanceConfigEntry | undefined;
  /** The config file's siblingRepos row, shown read-only under the list. */
  siblingRepos: InstanceConfigEntry | undefined;
  /** The panel's one save, which asks for a sign-in or the host passphrase first where a write needs one. */
  saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read only then. */
  shown: boolean;
}

/**
 * The boards a brief reads ticket context from, one row each with its
 * provider's mark: Edit opens the tracker's form under its row, Remove
 * takes it out, and Add tracker opens a new one's form under the list. One
 * form is open at a time. siblingRepos stays a config file row under it.
 */
export function TrackerList({
  trackers,
  siblingRepos,
  saver,
  shown,
}: TrackerListProps) {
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
        {trackers?.leftover === undefined ? undefined : (
          <p className={styles["note"]}>
            <Trans
              components={[
                <code key="line" className={styles["line"]}>
                  {trackers.leftover}
                </code>,
              ]}
              i18nKey="instance.leftover"
            />
          </p>
        )}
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
                  onEdit={() => {
                    list.toggle({
                      mode: TrackerFormModes.EDIT,
                      entryId: entry.id,
                    });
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
                        takenKinds={list.takenKinds}
                        onClose={list.close}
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
        <Button
          aria-controls={list.addFormId}
          aria-describedby={list.addDescribedBy}
          aria-expanded={list.adding}
          disabled={list.full || list.loading || list.failed || list.busy}
          ref={list.addRef}
          size={ButtonSizes.SM}
          onClick={() => {
            list.toggle({ mode: TrackerFormModes.ADD });
          }}
        >
          {t("instance.trackers.add")}
        </Button>
        {list.full ? (
          <p className={styles["note"]} id={list.fullHintId}>
            {list.fullHint}
          </p>
        ) : undefined}
      </div>
      <div className={styles["card"]} hidden={!list.adding} id={list.addFormId}>
        {list.adding ? (
          <TrackerForm
            busy={list.busy}
            label={t("instance.trackers.form.add")}
            problem={list.problem}
            saved={undefined}
            sending={list.sending}
            takenKinds={list.takenKinds}
            onClose={list.close}
            onSave={list.save}
          />
        ) : undefined}
      </div>
      {siblingRepos === undefined ? undefined : (
        <dl className={styles["file"]}>
          <ConfigRow
            configKey={InstanceConfigKeys.SIBLING_REPOS}
            entry={siblingRepos}
          />
        </dl>
      )}
      {list.siblingReposIdle ? (
        <p className={styles["note"]}>{t("instance.trackers.siblingIdle")}</p>
      ) : undefined}
    </section>
  );
}
