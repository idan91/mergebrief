import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import {
  ApiError,
  isSignedOutError,
  isSignInRequired,
} from "@web/data/apiFetch";
import { SignInPage } from "@web/components/SignInPage";
import { SIGN_IN_PATH } from "@web/data/sign-in";
import { prBriefErrorDetail } from "@web/features/brief/model";
import { StatusCard } from "../StatusCard";

export interface PrBriefErrorProps {
  error: unknown;
  /** The page the viewer is on, so a sign-in lands back on it. */
  returnTo?: string | undefined;
}

export function PrBriefError({ error, returnTo }: PrBriefErrorProps) {
  const { t } = useTranslation();
  if (isSignedOutError(error)) {
    return (
      <SignInPage
        heading={t("pulls.signIn.heading")}
        lead={t("pulls.signIn.detail")}
        returnTo={returnTo}
      />
    );
  }

  // Curated copy only, never `error.message`: an SSR loader or
  // server-function rejection serializes its own text, and even ApiError's
  // message embeds the request path.
  const detail = prBriefErrorDetail(t, error);
  const needsSignIn = error instanceof ApiError && isSignInRequired(error.code);
  const action = needsSignIn ? (
    <Button as="a" href={SIGN_IN_PATH} variant="primary">
      {t("pulls.errorBoundary.signIn")}
    </Button>
  ) : undefined;

  return (
    <main className="main" id="main-content" tabIndex={-1}>
      <StatusCard
        action={action}
        detail={detail}
        heading={t("pulls.errorBoundary.heading")}
        headingId="pr-brief-error-heading"
        testId="pr-brief-error"
      />
    </main>
  );
}
