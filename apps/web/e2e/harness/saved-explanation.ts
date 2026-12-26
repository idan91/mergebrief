import { execFileSync } from "node:child_process";
import { EXPLANATION_SETTING_KEY } from "brief-core/explanation-policy";
import { FIXTURE_BASE_SHA, FIXTURE_REV2_HEAD } from "../fixtures/ids";
import {
  buildDisplayPolicy,
  buildSavedResult,
} from "../fixtures/saved-explanation";
import {
  E2E_OPERATOR,
  E2E_OWNER_USER_ID,
  E2E_PG_CONTAINER,
  E2E_REPO_ID,
} from "./env";

function runSql(input: string, values: Record<string, string> = {}) {
  const args = Object.entries({
    owner: String(E2E_OWNER_USER_ID),
    reviewer: String(E2E_OPERATOR.userId),
    repo: String(E2E_REPO_ID),
    base: FIXTURE_BASE_SHA,
    head: FIXTURE_REV2_HEAD,
    setting: EXPLANATION_SETTING_KEY,
    ...values,
  }).flatMap(([name, value]) => ["-v", `${name}=${value}`]);
  const command = [
    "exec",
    "-i",
    E2E_PG_CONTAINER,
    "psql",
    "-XqAt",
    "-U",
    "e2e",
    "-v",
    "ON_ERROR_STOP=1",
    ...args,
  ];
  const output = execFileSync("docker", command, { input, encoding: "utf8" });
  return output.trim();
}

// The fixture owns the second reviewer's session. A pre-existing session or
// policy aborts setup before the test can overwrite someone else's changes.
export function seedSavedExplanation(): string {
  const policy = buildDisplayPolicy(E2E_REPO_ID);
  const result = buildSavedResult();
  return runSql(
    String.raw`
    begin;
    select b.id as brief, p.id as pull, encode(sha256(convert_to(b.body,'UTF8')), 'hex') as digest
    from brief b join pull_request p on p.id = b.pull_request_id
    where p.owner_user_id = :'owner' and p.repo_id = :'repo' and p.pr_number = 1
      and b.base_sha = :'base' and b.head_sha = :'head'
      and not exists (select from review_session where brief_id = b.id and reviewer_id = :'reviewer')
    \gset
    update instance_revision set revision = revision + 1 returning revision \gset
    insert into instance_setting(key, value, changed_at_revision)
    values (:'setting', :'policy', :revision);
    insert into explanation_attempt (pull_request_id, brief_id, request_key, reviewer_id, state, inputs, completed_at)
    values (:pull, :brief, 'saved-explanation', :'reviewer', 'completed', '{}', now())
    returning id as attempt \gset
    insert into explanation_result (pull_request_id, brief_id, attempt_id, body_version, body)
    values (:pull, :brief, :attempt, 2, (:'result'::jsonb || jsonb_build_object('briefDigest', :'digest'))::text)
    returning id;
    commit;
  `,
    { policy: JSON.stringify(policy), result: JSON.stringify(result) },
  );
}

export function removeSavedExplanation(result: string): void {
  runSql(
    String.raw`
    begin;
    select brief_id as brief, attempt_id as attempt from explanation_result where id = :'result' \gset
    delete from review_session where brief_id = :brief and reviewer_id = :'reviewer';
    delete from explanation_attempt where id = :attempt;
    delete from instance_setting where key = :'setting';
    update instance_revision set revision = revision + 1;
    commit;
  `,
    { result },
  );
}
