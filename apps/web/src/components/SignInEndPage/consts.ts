import { SignInOutcomes, type SignInOutcome } from "contract";

import type { SignInEndCopy } from "./types";

const FAILED_HEADING = "shell.signInEnd.failedHeading";

export const SIGN_IN_END_COPY: Record<SignInOutcome, SignInEndCopy> = {
  [SignInOutcomes.SIGNED_IN]: {
    heading: "shell.signInEnd.signedInHeading",
    detail: "shell.signInEnd.signedInDetail",
  },
  [SignInOutcomes.CANCELLED]: {
    heading: "shell.signInEnd.cancelledHeading",
    detail: "shell.signInEnd.cancelledDetail",
  },
  [SignInOutcomes.SIGN_IN_FAILED]: {
    heading: FAILED_HEADING,
    detail: "shell.signInEnd.signInFailedDetail",
  },
  [SignInOutcomes.GITHUB_UNAVAILABLE]: {
    heading: FAILED_HEADING,
    detail: "shell.signInEnd.githubUnavailableDetail",
  },
  [SignInOutcomes.NOT_ALLOWED]: {
    heading: FAILED_HEADING,
    detail: "shell.signInEnd.accountNotAllowedDetail",
  },
};

export const UNFINISHED_SIGN_IN_COPY: SignInEndCopy = {
  heading: "shell.signInEnd.unfinishedHeading",
  detail: "shell.signInEnd.unfinishedDetail",
};
