import type { SignInOutcome } from "contract";
import { useTranslation } from "react-i18next";

import { EmptyBlock } from "../EmptyBlock";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { getSignInEndCopy } from "./utils";
import styles from "./SignInEndPage.module.scss";

export interface SignInEndPageProps {
  outcome: SignInOutcome | undefined;
}

/** Where a sign-in started for the separate window ends: its outcome and nothing of the app. */
export function SignInEndPage({ outcome }: SignInEndPageProps) {
  const { t } = useTranslation();
  const copy = getSignInEndCopy(outcome);

  return (
    <main className={styles["main"]} id={MAIN_CONTENT_ID} tabIndex={-1}>
      <EmptyBlock
        detail={t(copy.detail)}
        ghostMark
        heading={<h1>{t(copy.heading)}</h1>}
      />
    </main>
  );
}
