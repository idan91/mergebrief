# Cap daily generation spend

The daily cap limits how many generation runs the instance starts in one UTC day, across every repository it serves. It is on by default ([the default](./configuration.md#drafts-spend-operators-allowed)), and only the operator sets it: no repository file can raise or lower it.

## Set the cap

The cap lives in the database. On the first start of `api` or `worker`, the value `spend.maxGenerationsPerDay` holds in `mergebrief.config.yaml` is copied there, or 300 when the file does not set it:

```yaml
# mergebrief.config.yaml, read on the first start only
spend:
  maxGenerationsPerDay: 50
```

After that first start the file's line is no longer read, and changing it changes nothing ([The daily cap and the draft wait](./configuration.md#the-daily-cap-and-the-draft-wait)). An Operator changes the cap in the browser:

1. Open Settings, then the **Instance** tab. **Daily cap** is on **Overview**, below **Daily runs**.
2. Type a whole number, 1 or more. To run with no cap, tick **No daily cap** instead.
3. Click **Save**.

The new cap applies to the next run, with no restart. The save needs a GitHub sign-in from the last 15 minutes, and the page asks for one when yours is older ([Change the daily cap](../use/reviewing.md#change-the-daily-cap)). The API takes the same change, from a browser session only: `PUT /api/instance-settings/daily-cap` ([API changelog](../api-changelog.md)).

Raising the cap or lifting it needs the host passphrase when the instance sets one ([Require a host passphrase for loosening changes](./security-model.md#require-a-host-passphrase-for-loosening-changes)); lowering it never does.

**Check:** [see today's count](#see-todays-count): the line now ends "of its 50 runs today" (Settings) or "of 50 runs started today" (CLI).

Briefs and high-level explanations draw from the same **Daily runs** total. Starting a new explanation uses one run. Reusing an answer, joining a request in progress or checking an estimate uses no additional runs. If the daily cap is 50 and 40 runs have started, 10 remain across both kinds of generation.

The instance cap reserves no share for any repository. You can set extra limits on explanations to leave room for ordinary Brief generation.

The cap counts runs, not money. It is a ceiling on what you are willing to spend in a day, not an invoice; set a spend limit at your provider too. It is what stands between a burst of webhooks and your model provider bill, since the webhook route has no rate limit of its own.

## See today's count

Only an [operator](./security-model.md#an-operator) can read it.

- **In the browser:** open Settings, then the **Instance** tab. **Daily runs**, on **Overview**, says "37 of 50 runs" with "13 remaining" beside it, and when the count resets in your time zone.
- **From the terminal:**

  ```sh
  mergebrief spend
  ```

  ```text
  37 of 50 runs started today · resets at 00:00 UTC
  ```

  `mergebrief spend --json` prints `startedRuns` and `cap`; `cap` is absent with no cap.

The count resets at 00:00 UTC.

## What happens at the cap

The worker skips the push before any provider call:

- The pull request's brief page says "Daily generation cap reached." with the reset time in the viewer's time zone. It is not shown as a failure.
- An Entry comment that already exists on the pull request is updated to say so. A capped pull request with no Entry comment gets none.
- The worker logs `spend.cap.trip` at `warn` with `repo`, `prId`, `headSha`, `cap` and `dayUtc` ([observability.md](./observability.md#event-vocabulary)). Alert on it.
- Nothing is queued for later. After the reset, the pull request gets its brief on its next push, review or other event that queues it. A pull request added by pasting its URL is briefed when its URL is pasted again.

## What counts

The counter is one record per started run, on the UTC day the run started:

- **Every started run counts,** in every repository, whether it succeeds, fails, or is superseded by a newer push. A push that is queued again (another push lands, a review is submitted) counts again, and so does every automatic retry. One busy pull request can use a day's runs by itself.
- **A run that makes no model call costs nothing.** A push that changed nothing, so its brief carries over whole, keeps its record at zero.
- **Queued jobs and capped skips do not count,** so a burst of webhooks cannot trip the cap before a token is spent.
- **A job that finds its brief already stored** (a review submitted after the brief, a retry whose brief landed before it failed) counts only if it still owes a model call, such as a delta for a reviewer, once, at that call. While the instance sits at the cap it is refused before any work.
- **Deleting a pull request does not give its runs back.**

One run can make several model calls: the brief, a revision narrative against the previous brief, and one delta per reviewer checkpoint. On a public or internal repository only the owner, organization members, collaborators and others with write access set a checkpoint, so outside reviewers add no calls; on a private repository every reviewer sets one.

### Large pull requests

A pull request too large for one model call is briefed in parts ([The large pool](./generators.md#the-large-pool)). It counts one run when it starts and one more for each part, claimed together once the plan names the parts. If the day has fewer runs left than the parts need, the run stops before any part is briefed, and the brief page says how many runs it needs and how many are left. A retry pays only for the parts it has not stored yet. **Daily runs** in Settings shows how many runs were briefed in parts and how many they took.

### Calls the cap does not count

Two extra model calls ride on a run without counting, but your provider bills them:

- **Summary Media.** A pull request whose description holds images or videos makes one call after the brief to pick its Summary Media. If it fails, the brief ships without it and carries a `summary-media-failed` warning.
- **Product diff.** A brief written in one call is followed by one more that writes its Product diff, reading the diff a second time: expect roughly the brief call's input tokens again and a small answer. If it fails, the brief ships without it and carries a `product-diff-failed` warning. A pull request briefed in parts makes no such call.

The count is exact across slots and worker processes: every start takes one instance-wide lock, so several slots cannot start past the cap together.

## High-level explanations

A high-level explanation is an optional shared reading of one stored Brief. A push, a page view and an estimate do not start a run. Ordinary Brief generation can continue with Combined disabled.

### What leaves the instance

New settings start with **Use the same provider and model** checked. The high-level explanation follows the saved Brief generator, including its effort. Uncheck the box to choose a separate provider, model or effort. Earlier saved choices stay separate until you check the box.

Changing a priced model pauses requests until you enter its prices and allow requests again. A switch between unpriced subscriptions keeps the subscription permission. A change between subscription and API billing requires fresh approval. The estimate in the API and the CLI always names the recipient. The page does not show it: a click on **Explain this pull request** checks the estimate and starts the run.

Opening a Brief or checking an estimate sends nothing to the model provider. An estimate identifies the recipient of the complete numbered comparison and frozen instructions. After a request the worker rechecks access, the revision and the Operator limits. It reserves one Started run for generation. MergeBrief never switches to a different provider or model, shortens the comparison or retries the generation.

- **Claude Code, Codex and Cursor** use the selected CLI's existing login on a host worker. Install and sign in to that CLI, then select **Allow subscription requests**. No API Connection is needed. The container image cannot run these CLIs. MergeBrief reserves the packet's UTF-8 byte length plus 8,192 tokens of framing headroom and the requested output allowance. Before reserving a run, the worker checks the CLI version and verifies subscription login without passing the comparison. It launches one generation command and includes forced shutdown in its deadline. The CLI controls its own instructions, supported effort levels, internal retries and usage. These allowances are estimates. Claude Code also receives an output cap. A reported overrun rejects the result and can still use quota. Leave subscription requests off if you need hard provider limits.
- **OpenAI, Anthropic and OpenRouter** use the chosen provider's active Connection at its standard API origin. Supply input and output prices for that model. MergeBrief estimates from the serialized request size. After confirmation, OpenAI and Anthropic receive the input for a token count before generation. A missing, invalid or excessive count stops the request. OpenRouter uses a local size check, denies data collection and disables fallback routing. Keep the same OpenRouter provider restrictions in the API and worker configuration files. Unsupported options block an estimate. A change to the routing restrictions invalidates a pending request. Choose a specific model that supports the provider's requested parameters. A rejected request or unexpected response model cannot trigger a second attempt.

The worker claims each API preflight once and rechecks access after counting. A fresh confirmation after quote expiry can replace a worker interrupted during counting. It cannot replace a dispatched attempt. The Astra standard-context limits still apply when that model is selected. Complete the [upgrade checks](./upgrade.md#roll-out-combined-in-stages) before permitting requests.

### Set limits before permitting requests

1. As an Operator, open **Settings → Instance → Generation → High-level explanation**. New settings default to the shared generation budget with display and requests off. Search by owner or repository name and select a match to include it. Remove it to withdraw access. To include current and future repositories, select **All repositories**. In this mode, use search to add exceptions. Existing restrictions still apply, and removing an exception restores the instance defaults for that repository. Reviewers still need repository access. Neither option starts generation.
2. Start with **Show saved answers** only. **Allow initial requests** and **Allow update requests** are separate. Updates still require a deliberate request. Turning off display blocks both kinds of request. Saving uses the current Instance settings revision and the host passphrase when required. Reload after a conflict.
3. Set per-request input, output, total token and timeout ceilings. Reserve space for both the answer and reasoning. Reported output already includes reasoning. The complete comparison and request must fit. An incomplete or oversized comparison cannot be shortened to fit.
4. Enter input and output prices per million tokens in ordinary currency units. Use the same currency for the cost budgets. All API routes require both prices. A subscription requires explicit permission even when prices are supplied.
5. Keep **Use the shared generation budget** checked to use the daily run cap shown on **Overview**. If the instance has no daily cap, this mode adds no daily ceiling. Per-request limits and explicit repository restrictions still apply. The shared cap counts runs only. It does not cap the provider bill.
6. To limit explanations further, uncheck the shared option. Enter daily runs and tokens for the whole instance, plus cost if prices are set. For an unpriced subscription such as Claude Code there is no cost field. **Apply to all five budgets** copies the values once. Open **Advanced limits** to set separate caps per repository, caller, pull request or provider. A zero in any applicable field blocks requests. These limits reset at midnight UTC and cannot raise the shared cap.

Previously saved explanation budgets stay in effect. Switching to the shared budget keeps your extra limits for later and requires the same authorization as raising a limit when requests are active. Older unpriced subscriptions keep their original cost check until you select **Use the shared generation budget** and save. To set separate run and token limits without a cost check, uncheck the option after that save.

The API binds a quote to the requester, credential, revision and prepared inputs for five minutes. Restarting an API process or routing the confirmation to a different process can invalidate the quote. Refresh the estimate and check it again. Concurrent matching requests can join one attempt or reuse a permitted result. A running attempt reserves capacity before the generation request. A timeout can cost money even if no answer appears.

### Observe and stop

Record the attempt ID, revision, timestamps, state, refusal category, measured usage and known cost. Compare queued, dispatched and completed counts with the reservation ledger and the provider's records. Record missing usage as unknown. Do not copy prompts, answers, source excerpts, private review work, review bodies or credentials into logs or incident reports.

Stop new requests for unexpected spend, repeat delivery or lost authorization. Disable display as well for wrong or forbidden evidence. Preserve the affected IDs and outstanding reservations. Use [status and history](../use/cli.md#read-a-shared-explanation) with an authorized account. Reconcile uncertain work against the original provider record before any further attempt. A restarted worker must never resend an uncertain request.

Display controls do not erase stored records. Pull request and Brief deletion can remove associated observations, attempts and results. Review retention and backups before a purge, protect unresolved delivery records and verify that deleted answers cannot be read or reused. A later upgrade must not reconstruct deleted evidence.
