import type { AllowedPersonView } from "contract";
import type { PersonProfile, ReviewerGitHub } from "github";
import type { Mutable, Result } from "types/utils";
import { AllowedListFailureCodes, type AllowedListFailure } from "./types";

type PersonLookup = Pick<ReviewerGitHub, "fetchPersonByLogin">;

/** The person at exactly `login`, on the Operator's own GitHub token. */
export async function lookUpPerson(
  github: PersonLookup,
  login: string,
): Promise<Result<PersonProfile, AllowedListFailure>> {
  const found = await github.fetchPersonByLogin(login);
  if (!found.ok) {
    return {
      ok: false,
      error: {
        code: AllowedListFailureCodes.PERSON_LOOKUP_DENIED,
        error: found.error,
      },
    };
  }
  if (found.value === undefined) {
    return { ok: false, error: { code: AllowedListFailureCodes.NOT_FOUND } };
  }
  return { ok: true, value: found.value };
}

/** Who the Operator is about to add, for them to confirm by name and avatar. */
export async function findAllowedPerson(
  github: PersonLookup,
  login: string,
): Promise<Result<AllowedPersonView, AllowedListFailure>> {
  const person = await lookUpPerson(github, login);
  if (!person.ok) {
    return person;
  }
  const view: Mutable<AllowedPersonView> = {
    githubId: String(person.value.id),
    login: person.value.login,
    avatarUrl: person.value.avatarUrl,
  };
  if (person.value.name !== undefined) {
    view.name = person.value.name;
  }
  return { ok: true, value: view };
}
