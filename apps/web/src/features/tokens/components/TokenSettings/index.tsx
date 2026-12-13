// API-token settings section. All flow state lives in `useTokenSettings` -
// this component only wires it to the DOM.
import { Trans, useTranslation } from "react-i18next";
import { RequestBounds } from "contract";
import { useTokenSettings, SCOPE_UNCHOSEN } from "../../hooks/useTokenSettings";
import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { renderedLocale } from "../../../../i18n/locale";
import { SCOPE_LABEL_KEY, SCOPE_ORDER } from "./consts";
import { CreatedToken } from "./CreatedToken";
import { TokenRow } from "./TokenRow";
import { useCreateFormDisclosure } from "./hooks/useCreateFormDisclosure";
import styles from "./TokenSettings.module.scss";
import { ExpiryChoices, MintFields } from "../../types";
import { describeToken, parseExpiryChoice, parseScopeChoice } from "./utils";

export interface TokenSettingsProps {
  /** Only fetch/render once the viewer is known to be signed in. */
  enabled: boolean;
}

// An identifier, never copy: a translated binary name would be a broken instruction.
const CLI_BINARY = "mergebrief";
const HEADING_ID = "token-settings-heading";
const SCOPE_HINT_ID = "token-scope-hint";
const CREATE_BLOCKED_ID = "token-create-blocked";
const CREATE_FORM_ID = "token-create-form";

export function TokenSettings({ enabled }: TokenSettingsProps) {
  const { i18n, t } = useTranslation();
  const state = useTokenSettings(enabled);
  const locale = renderedLocale(i18n.resolvedLanguage);
  const disclosure = useCreateFormDisclosure();

  if (!enabled) {
    return null;
  }

  function finishWithToken() {
    state.dismissMintedToken();
    disclosure.focusAfterToken();
  }

  const shownBlock = state.name === "" ? undefined : state.mintBlocked;
  const nameBlocked = shownBlock?.field === MintFields.NAME;
  const scopeDescribedBy =
    shownBlock?.field === MintFields.SCOPE
      ? `${SCOPE_HINT_ID} ${CREATE_BLOCKED_ID}`
      : SCOPE_HINT_ID;
  const createHeld = state.mintPending || state.mintBlocked !== undefined;
  const listEmpty = state.tokens !== undefined && state.tokens.length === 0;
  const hasTokens = state.tokens !== undefined && state.tokens.length > 0;
  const revokeInFlight = state.revokePendingId !== null;
  const createLabel = state.mintPending
    ? t("tokens.creating")
    : t("tokens.createToken");
  const tokenRows = (state.tokens ?? []).map((token) => ({
    id: token.id,
    name: token.name,
    meta: describeToken(t, locale, token),
    revoked: token.revokedAt !== undefined,
    revokedHere: state.revokedHereId === token.id,
    revoking: state.revokePendingId === token.id,
  }));
  const disclosureLabel = disclosure.open
    ? t("tokens.closeForm")
    : t("tokens.newToken");
  // The shown-once Copy is the view's one primary while the token is up.
  const createVariant =
    state.mintedToken === null
      ? ButtonVariants.PRIMARY
      : ButtonVariants.SECONDARY;

  return (
    <section aria-labelledby={HEADING_ID} className={styles["root"]}>
      <div className={styles["header"]}>
        <h2 className={styles["heading"]} id={HEADING_ID}>
          <Icon name={IconNames.TERMINAL} />
          {t("tokens.heading")}
        </h2>
        <Button
          ref={disclosure.openerRef}
          aria-controls={CREATE_FORM_ID}
          aria-expanded={disclosure.open}
          onClick={disclosure.toggle}
          size={ButtonSizes.SM}
        >
          {disclosureLabel}
        </Button>
      </div>
      <p className={styles["copy"]}>
        <Trans
          components={[<code key="cli">{CLI_BINARY}</code>]}
          i18nKey="tokens.intro"
        />
      </p>

      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbling from the form's own fields closes the disclosure; the fields stay the interactive elements */}
      <form
        className={styles["createForm"]}
        hidden={!disclosure.open}
        id={CREATE_FORM_ID}
        onKeyDown={disclosure.closeOnEscape}
        onSubmit={(event) => {
          event.preventDefault();
          state.submitMint();
        }}
      >
        <label className={styles["field"]}>
          <span>{t("tokens.nameLabel")}</span>
          <input
            aria-describedby={nameBlocked ? CREATE_BLOCKED_ID : undefined}
            aria-invalid={nameBlocked || undefined}
            maxLength={RequestBounds.TOKEN_NAME_LENGTH}
            onChange={(event) => state.setName(event.target.value)}
            placeholder={t("tokens.namePlaceholder")}
            ref={disclosure.nameRef}
            type="text"
            value={state.name}
          />
        </label>
        <label className={styles["field"]}>
          <span>{t("tokens.scopeLabel")}</span>
          <span className={styles["selectWrap"]}>
            {/* No pre-selection: a token's reach is stated, never inherited -
                the server refuses a create that names none. */}
            <select
              aria-describedby={scopeDescribedBy}
              onChange={(event) => {
                const choice = parseScopeChoice(event.target.value);
                if (choice !== undefined) {
                  state.setScope(choice);
                }
              }}
              required
              value={state.scope}
            >
              <option value={SCOPE_UNCHOSEN}>{t("tokens.scopeChoose")}</option>
              {SCOPE_ORDER.map((scope) => (
                <option key={scope} value={scope}>
                  {t(SCOPE_LABEL_KEY[scope])}
                </option>
              ))}
            </select>
            <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
          </span>
        </label>
        <label className={styles["field"]}>
          <span>{t("tokens.expiresLabel")}</span>
          <span className={styles["selectWrap"]}>
            <select
              onChange={(event) => {
                const choice = parseExpiryChoice(event.target.value);
                if (choice !== undefined) {
                  state.setExpiry(choice);
                }
              }}
              value={state.expiry}
            >
              <option value={ExpiryChoices.THIRTY_DAYS}>
                {t("tokens.expiry30")}
              </option>
              <option value={ExpiryChoices.NINETY_DAYS}>
                {t("tokens.expiry90")}
              </option>
              <option value={ExpiryChoices.ONE_YEAR}>
                {t("tokens.expiry365")}
              </option>
              <option value={ExpiryChoices.NONE}>{t("tokens.noExpiry")}</option>
            </select>
            <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
          </span>
        </label>
        <Button
          className={styles["create"]}
          disabled={createHeld}
          loading={state.mintPending}
          type="submit"
          variant={createVariant}
        >
          {createLabel}
        </Button>
        <p className={styles["hint"]} id={SCOPE_HINT_ID}>
          {t("tokens.scopeHint")}
        </p>
        {shownBlock === undefined ? null : (
          <p className={styles["hint"]} id={CREATE_BLOCKED_ID}>
            {shownBlock.reason}
          </p>
        )}
        {state.mintError !== null ? (
          <p className={styles["error"]} role="alert">
            {state.mintError}
          </p>
        ) : null}
      </form>

      {state.mintedToken !== null ? (
        <CreatedToken
          dismiss={finishWithToken}
          key={state.mintedToken.apiToken.id}
          token={state.mintedToken.token}
        />
      ) : null}

      {state.tokensError ? (
        <p className={styles["error"]} role="alert">
          {t("tokens.loadFailed")}
        </p>
      ) : null}
      {listEmpty ? (
        <p className={styles["empty"]}>{t("tokens.noTokens")}</p>
      ) : null}
      {hasTokens ? (
        <ul className={styles["list"]}>
          {tokenRows.map((row) => (
            <TokenRow
              key={row.id}
              meta={row.meta}
              name={row.name}
              revoke={() => state.revoke(row.id)}
              revokeInFlight={revokeInFlight}
              revoked={row.revoked}
              revokedHere={row.revokedHere}
              revoking={row.revoking}
            />
          ))}
        </ul>
      ) : null}
      {hasTokens ? (
        <span className="sr-only" role="status">
          {state.revokeAnnouncement}
        </span>
      ) : null}
      {state.revokeError !== null ? (
        <p className={styles["error"]} role="alert">
          {state.revokeError}
        </p>
      ) : null}
    </section>
  );
}
