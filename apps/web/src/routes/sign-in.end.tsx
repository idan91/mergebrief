// The small page a sign-in started for the separate window ends on, for
// every outcome. It renders nothing of the app, so the window never becomes
// a second copy of it.
import { createFileRoute } from "@tanstack/react-router";

import { SignInEndPage } from "@web/components/SignInEndPage";
import {
  getSignInEndCopy,
  parseSignInEndSearch,
  parseSignInOutcome,
} from "@web/components/SignInEndPage/utils";
import { appI18n } from "../i18n/I18nProvider";
import { buildPageTitle } from "@web/utils/pageTitle";

export const Route = createFileRoute("/sign-in/end")({
  validateSearch: parseSignInEndSearch,
  head: ({ match }) => {
    const copy = getSignInEndCopy(parseSignInOutcome(match.search.outcome));
    const title = buildPageTitle(appI18n.t, [appI18n.t(copy.heading)]);

    return { meta: [{ title }] };
  },
  component: SignInEnd,
});

function SignInEnd() {
  const search = Route.useSearch();

  return <SignInEndPage outcome={parseSignInOutcome(search.outcome)} />;
}
