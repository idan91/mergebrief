// `/api/instance-settings/<key>`: the single values an Operator saves, on a
// browser session: the daily cap, the draft wait, the generator form, each
// generator knob and CLI timer, the two retention windows and the update
// check switch, and the attachment limits as one form. Each route names its
// key from a constant, judges the effect against the value in effect, and
// saves through `saveSettingForRequest` (`saveSettingsForRequest` for the
// form).
import { ProductActionIds, ProductQueryIds } from "contract";
import { listRunnableProviders } from "generators/generator-settings";
import {
  createConnectionStore,
  createInstanceSettingsStore,
  createProviderModelStore,
} from "persistence";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import {
  createReadExplanationPolicyHandler,
  createSaveExplanationPolicyHandler,
} from "./explanation-policy";
import { createSaveAttachmentLimitsHandler } from "./attachment-limits";
import {
  ATTACHMENTS_PATH,
  AUDIT_RETENTION_PATH,
  EXPLANATION_POLICY_PATH,
  DAILY_CAP_PATH,
  DRAFT_DEBOUNCE_PATH,
  GENERATOR_PATH,
  KNOB_ROUTES,
  OPERATOR_POLICY,
  PULL_REQUEST_RETENTION_PATH,
  UPDATE_CHECK_PATH,
} from "./consts";
import {
  AUDIT_RETENTION_ROUTE,
  PULL_REQUEST_RETENTION_ROUTE,
  createSaveRetentionHandler,
  createSaveUpdateCheckHandler,
} from "./data-values";
import { createSaveGeneratorHandler } from "./generator";
import { createSaveKnobHandler } from "./generator-knobs";
import {
  createSaveDailyCapHandler,
  createSaveDraftDebounceHandler,
} from "./policy-values";
import type { RouteContext, SettingValuesRouteDeps } from "./types";

export function settingValuesRoute(
  deps: SettingValuesRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createInstanceSettingsStore(deps.handle);
  const saveDeps: SaveSettingDeps = {
    store,
    now: deps.now ?? (() => new Date()),
    passphrase: deps.settingsPassphrase,
  };
  const route: RouteContext = {
    store,
    saveDeps,
    connections: createConnectionStore(deps.handle),
    models: createProviderModelStore(deps.handle),
    generatorProviders:
      deps.generatorProviders ?? listRunnableProviders(undefined),
  };
  const knobPaths = KNOB_ROUTES.map((knob) => `/${knob.key}`);

  // Scoped to this router's own paths: it mounts beside the `allowed`
  // router under the same prefix, which runs its own session layer.
  for (const path of [
    EXPLANATION_POLICY_PATH,
    DAILY_CAP_PATH,
    DRAFT_DEBOUNCE_PATH,
    GENERATOR_PATH,
    ATTACHMENTS_PATH,
    PULL_REQUEST_RETENTION_PATH,
    AUDIT_RETENTION_PATH,
    UPDATE_CHECK_PATH,
    ...knobPaths,
  ]) {
    app.use(path, sessionLayer(deps), accessStampLayer());
  }
  app.query(
    { id: ProductQueryIds.READ_EXPLANATION_POLICY, ...OPERATOR_POLICY },
    EXPLANATION_POLICY_PATH,
    createReadExplanationPolicyHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_EXPLANATION_POLICY, ...OPERATOR_POLICY },
    EXPLANATION_POLICY_PATH,
    createSaveExplanationPolicyHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_DAILY_CAP, ...OPERATOR_POLICY },
    DAILY_CAP_PATH,
    createSaveDailyCapHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_DRAFT_DEBOUNCE, ...OPERATOR_POLICY },
    DRAFT_DEBOUNCE_PATH,
    createSaveDraftDebounceHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_GENERATOR, ...OPERATOR_POLICY },
    GENERATOR_PATH,
    createSaveGeneratorHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_ATTACHMENT_LIMITS, ...OPERATOR_POLICY },
    ATTACHMENTS_PATH,
    createSaveAttachmentLimitsHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_PULL_REQUEST_RETENTION, ...OPERATOR_POLICY },
    PULL_REQUEST_RETENTION_PATH,
    createSaveRetentionHandler(route, PULL_REQUEST_RETENTION_ROUTE),
  );
  app.action(
    { id: ProductActionIds.SET_AUDIT_RETENTION, ...OPERATOR_POLICY },
    AUDIT_RETENTION_PATH,
    createSaveRetentionHandler(route, AUDIT_RETENTION_ROUTE),
  );
  app.action(
    { id: ProductActionIds.SET_UPDATE_CHECK, ...OPERATOR_POLICY },
    UPDATE_CHECK_PATH,
    createSaveUpdateCheckHandler(route),
  );
  for (const knob of KNOB_ROUTES) {
    app.action(
      { id: knob.id, ...OPERATOR_POLICY },
      `/${knob.key}`,
      createSaveKnobHandler(route, knob),
    );
  }
  return app;
}
