import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@web/components/Checkbox";
import { isProvider } from "@web/utils/provider-brand";
import { GeneratorFields } from "../GeneratorFields";
import { FieldColumn } from "../GeneratorForm/FieldColumn";
import { ModelInput } from "../GeneratorForm/ModelInput";
import type { StoredChoice } from "../GeneratorForm/types";
import { SaveActions } from "../SaveActions";
import type { SettingSaver } from "../setting-save/types";
import { DailyBudgets } from "./DailyBudgets";
import { Repositories } from "./Repositories";
import { PolicyNumbers } from "./PolicyNumbers";
import {
  EMPTY_PRICES,
  PROVIDER_OPTIONS,
  PERMISSIONS,
  LIMITS,
  RESERVES,
  PRICES,
} from "./consts";
import { useCombinedPolicyEditorFacade } from "./useCombinedPolicyEditorFacade";
import styles from "./CombinedPolicyEditor.module.scss";

export interface CombinedPolicyEditorProps {
  generator: StoredChoice;
  revision: string;
  saver: SettingSaver;
  shown: boolean;
}
export function CombinedPolicyEditor(props: CombinedPolicyEditorProps) {
  const { t } = useTranslation();
  const heading = useId();
  const modelId = useId();
  const modelLabelId = useId();
  const modelHintId = useId();
  const subscriptionHintId = useId();
  const budgetHintId = useId();
  const form = useCombinedPolicyEditorFacade(props);
  const { draft, change, changeRoute, problem, subscription } = form;
  const { route } = draft;
  const allRepositories = draft.allRepositories === true;
  const shared = draft.useSharedBudget === true;
  const guidance = problem === "instance.combined.pending";
  const unpriced = subscription && !draft.tariff;
  function chooseProvider(value: string) {
    const changed = isProvider(value) && value !== route.provider;
    if (changed) {
      const model = route.provider === undefined ? route.model : "";
      changeRoute({ ...route, provider: value, model });
    }
  }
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
        noValidate
        aria-labelledby={heading}
        className={styles["card"]}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        {form.syncing ? (
          <p role="status">{t("instance.combined.loading")}</p>
        ) : null}
        <fieldset
          className={styles["group"]}
          disabled={form.syncing}
          inert={form.sending || form.syncing}
        >
          <p>
            {form.unset
              ? t("instance.combined.unsaved")
              : t("instance.combined.intro")}
          </p>
          <Checkbox
            checked={draft.useGenerator === true}
            onChange={form.followGenerator}
          >
            {t("instance.combined.follow")}
          </Checkbox>
          <fieldset className={styles["route"]} disabled={draft.useGenerator}>
            <GeneratorFields
              provider={route.provider}
              effort={route.effort}
              providerOptions={PROVIDER_OPTIONS}
              onProvider={chooseProvider}
              onEffort={(effort) => changeRoute({ ...route, effort })}
            >
              <FieldColumn
                controlId={modelId}
                label={t("instance.key.model")}
                labelId={modelLabelId}
              >
                <ModelInput
                  id={modelId}
                  describedBy={form.invalidModel ? modelHintId : undefined}
                  invalid={form.invalidModel}
                  required
                  value={route.model}
                  onChange={(model) => changeRoute({ ...route, model })}
                />
              </FieldColumn>
            </GeneratorFields>
          </fieldset>
          {draft.useGenerator && !form.hasGenerator ? (
            <p role="status">{t("instance.combined.missingGenerator")}</p>
          ) : null}
          {!form.unset && !draft.useGenerator && (
            <p>{t("instance.combined.reset")}</p>
          )}
          {form.invalidModel && (
            <p id={modelHintId}>{t("instance.combined.modelHint")}</p>
          )}
          {subscription ? (
            <>
              <p id={subscriptionHintId}>
                {t("instance.combined.subscriptionHint")}
              </p>
              <Checkbox
                describedBy={subscriptionHintId}
                checked={draft.allowUnpricedSubscription}
                onChange={(checked) =>
                  change({ ...draft, allowUnpricedSubscription: checked })
                }
              >
                {t("instance.combined.subscription")}
              </Checkbox>
            </>
          ) : null}
          {form.api ? <p>{t("instance.combined.apiHint")}</p> : null}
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
              {unpriced ? null : <p>{t("instance.combined.priceHint")}</p>}
            </div>
          </details>
          <Checkbox
            describedBy={budgetHintId}
            checked={shared}
            onChange={form.changeBudget}
          >
            {t("instance.combined.budgets.shared")}
          </Checkbox>
          <p id={budgetHintId}>
            {t("spend.explanations")}{" "}
            {t("instance.combined.budgets.sharedHint")}
          </p>
          {shared ? null : (
            <DailyBudgets
              legacy={draft.useSharedBudget === undefined}
              daily={draft.daily}
              onChange={(daily) => change({ ...draft, daily })}
              unpriced={unpriced}
            />
          )}
          <Repositories
            rows={draft.repositories}
            allRepositories={allRepositories}
            onScope={form.changeScope}
            unpriced={unpriced}
            repos={form.repos}
            loading={form.loadingRepos}
            failed={form.failedRepos}
            onRetry={form.retryRepos}
            text={form.searchText}
            onType={form.setSearchText}
            onEdit={form.changeRepositories}
          />
        </fieldset>
        {problem ? (
          <p role={guidance ? undefined : "alert"}>{t(problem)}</p>
        ) : undefined}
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
