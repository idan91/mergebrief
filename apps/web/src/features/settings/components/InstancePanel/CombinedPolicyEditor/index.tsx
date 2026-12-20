import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@web/components/Checkbox";
import { SaveActions } from "../SaveActions";
import type { SettingSaver } from "../setting-save/types";
import { Repositories } from "./Repositories";
import { PolicyNumbers } from "./PolicyNumbers";
import {
  EMPTY_PRICES,
  PERMISSIONS,
  LIMITS,
  RESERVES,
  PRICES,
  SCOPES,
  USAGE,
} from "./consts";
import { useCombinedPolicyEditorFacade } from "./useCombinedPolicyEditorFacade";
import styles from "./CombinedPolicyEditor.module.scss";

export interface CombinedPolicyEditorProps {
  saver: SettingSaver;
  shown: boolean;
}
export function CombinedPolicyEditor(props: CombinedPolicyEditorProps) {
  const { t } = useTranslation();
  const heading = useId();
  const form = useCombinedPolicyEditorFacade(props);
  const { draft, change, problem } = form;
  if (form.failed) {
    return <p role="status">{t("instance.combined.unavailable")}</p>;
  }
  if (form.loading) {
    return <p role="status">{t("instance.combined.loading")}</p>;
  }
  return (
    <section className={styles["group"]}>
      <h2 className={styles["heading"]} id={heading}>
        {t("instance.combined.heading")}
      </h2>
      <form
        aria-labelledby={heading}
        className={styles["card"]}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        <div className={styles["group"]} inert={form.sending}>
          {form.unset ? <p>{t("instance.combined.unsaved")}</p> : undefined}
          <p>{t("instance.combined.intro")}</p>
          {PERMISSIONS.map((key) => (
            <Checkbox
              key={key}
              checked={draft[key]}
              inputRef={key === "display" ? form.displayRef : undefined}
              onChange={(checked) => change({ ...draft, [key]: checked })}
            >
              {t(`instance.combined.${key}`)}
            </Checkbox>
          ))}
          <details>
            <summary>{t("instance.combined.request")}</summary>
            <div className={styles["group"]}>
              <p>
                {t("instance.combined.route", { model: draft.route.model })}
              </p>
              <PolicyNumbers
                label={t("instance.combined.limits")}
                fields={LIMITS}
                values={draft.limits}
                onEdit={(limits) => change({ ...draft, limits })}
              />
              <PolicyNumbers
                label={t("instance.combined.reserve")}
                fields={RESERVES}
                values={draft}
                onEdit={change}
              />
              <p>{t("instance.combined.reservations")}</p>
              <Checkbox
                checked={draft.tariff !== undefined}
                onChange={(checked) =>
                  change({
                    ...draft,
                    tariff: checked ? EMPTY_PRICES : undefined,
                  })
                }
              >
                {t("instance.combined.rates")}
              </Checkbox>
              {draft.tariff ? (
                <PolicyNumbers
                  label={t("instance.combined.tariff")}
                  fields={PRICES}
                  values={draft.tariff}
                  onEdit={(tariff) => change({ ...draft, tariff })}
                />
              ) : undefined}
              <Checkbox
                checked={draft.allowUnpricedSubscription}
                onChange={(checked) =>
                  change({ ...draft, allowUnpricedSubscription: checked })
                }
              >
                {t("instance.combined.unpriced")}
              </Checkbox>
              <p>{t("instance.combined.priceHint")}</p>
            </div>
          </details>
          <details>
            <summary>{t("instance.combined.daily")}</summary>
            <div className={styles["group"]}>
              <p>{t("instance.combined.usage")}</p>
              {SCOPES.map((scope) => (
                <PolicyNumbers
                  key={scope}
                  minimum={0}
                  label={t(`instance.combined.${scope}`)}
                  fields={USAGE}
                  values={draft.daily[scope]}
                  onEdit={(caps) =>
                    change({
                      ...draft,
                      daily: { ...draft.daily, [scope]: caps },
                    })
                  }
                />
              ))}
            </div>
          </details>
          <Repositories
            rows={draft.repositories}
            repoId={form.repoId}
            onType={form.setRepoId}
            onEdit={(repositories) => change({ ...draft, repositories })}
          />
        </div>
        {problem ? <p role="alert">{t(problem)}</p> : undefined}
        <SaveActions
          busy={props.saver.busy}
          dirty={form.dirty}
          holdsSave
          savable={form.savable}
          saved={form.saved}
          saveRef={form.saveRef}
          sending={form.sending}
          onCancel={form.cancel}
        />
      </form>
    </section>
  );
}
