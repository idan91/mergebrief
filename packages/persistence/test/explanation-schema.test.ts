import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

it("allows one active attempt per comparison even without an installation", async () => {
  await shared.db.execute(sql`
    insert into pull_request (owner_user_id, repo_id, pr_number, repo_slug, state, source)
      values (12, 23, 34, 'tools/preview', 'open', 'url');
  `);
  await shared.db.execute(sql`
    insert into brief (pull_request_id, base_sha, head_sha, head_index, commit_count, provider, model, effort, used_group_ids, body_version, body)
      select id, 'base', 'head', 1, 1, 'provider', 'model', 'medium', '{}', 1, '{}' from pull_request;
  `);
  const request = sql`
    insert into explanation_attempt (brief_id, pull_request_id, request_key, reviewer_id, state, inputs)
      select id, pull_request_id, 'same', 12, 'waiting', '{}' from brief
      on conflict do nothing returning id
  `;
  expect((await shared.db.execute(request)).rows).toHaveLength(1);
  expect((await shared.db.execute(request)).rows).toHaveLength(0);
  await shared.db.execute(
    sql`update explanation_attempt set state = 'validating'`,
  );
  expect((await shared.db.execute(request)).rows).toHaveLength(0);
  await shared.db.execute(
    sql`update explanation_attempt set state = 'uncertain'`,
  );
  expect((await shared.db.execute(request)).rows).toHaveLength(1);
});
