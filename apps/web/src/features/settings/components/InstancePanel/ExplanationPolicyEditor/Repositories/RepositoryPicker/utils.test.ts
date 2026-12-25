import { expect, it } from "vitest";
import { appI18n } from "@web/i18n/I18nProvider";
import { describeRepositoryMatches, findRepositoryMatches } from "./utils";

it("keeps an exact full name reachable beyond the visible matches", () => {
  const others = Array.from({ length: 10 }, (_, index) => ({
    repoId: String(index),
    fullName: `${index}team/api`,
  }));
  const exact = { repoId: "23", fullName: "team/api" };
  const { matches, more } = findRepositoryMatches(
    [...others, exact],
    " TEAM/API ",
  );
  expect(matches[0]).toEqual(exact);
  expect(matches).toHaveLength(6);
  expect(more).toBe(true);
});

it("reports the visible limit when there are more matches", () => {
  const repos = Array.from({ length: 9 }, (_, index) => ({
    repoId: String(index),
    fullName: `team/site-${index}`,
  }));
  const state = { repos, full: false, failed: false, loading: false };
  const results = findRepositoryMatches(repos, "site");
  const description = describeRepositoryMatches(appI18n.t, state, results);
  expect(description).toBe(
    "Showing the first 6 matches. Type more to narrow the list.",
  );
});
