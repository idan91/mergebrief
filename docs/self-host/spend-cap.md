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

Briefs and high-level explanations draw from the same **Daily runs** total. Starting a new explanation uses one run, or two when its first answer leaves out the change the title names ([What each one costs](#what-each-one-costs)). A very large pull request is explained in parts and uses one run for each part, plus one, and one more for each call made again ([Very large pull requests](#very-large-pull-requests)). Reusing an answer, joining a request in progress or checking an estimate uses no additional runs. If the daily cap is 50 and 40 runs have started, 10 remain across both kinds of generation.

The instance cap reserves no share for any repository or for either kind of generation.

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

A high-level explanation is an optional shared reading of one stored Brief. It is off until an Operator turns it on, and a Brief never fails because of one.

### Turn them on

1. Open **Settings → Instance → Generation → High-level explanation**.
2. Choose when to generate one:
   - **Off** generates none and hides the ones already stored.
   - **On demand** lets reviewers ask for one on a pull request.
   - **Automatic** generates one with every Brief, which opens once the explanation is written. Reviewers can still ask for one.
3. Under **Repositories**, keep **All**, or choose **Selected** and search for each repository by name. **All** covers every current and future repository with the GitHub App installed. A pull request added by its URL alone is covered only when its repository is listed. The search finds that repository once the pull request is in your own Inbox.
4. Explanations use the same provider and model as briefs. To choose others, click **Use a different model**. Explanations are sent only to a provider's own address, so with [`generator.baseUrl`](./generators.md#route-through-a-gateway-or-your-own-server) set for the provider of your briefs, choose another provider here.
5. Click **Save**.

Turning explanations on, moving to Automatic, adding repositories and changing the provider or model need the host passphrase when the instance sets one. So does going from **All** to **Selected** with a repository listed, because a listed repository also covers pull requests added by URL. Turning them off, moving to On demand and removing repositories never do.

**Check:** on a pull request of a covered repository, the Brief page offers an explanation.

### What Automatic does

The explanation is the last step of generating a Brief. The worker writes the Brief, then its explanation, and then opens both on the pull request and in the GitHub comment. The waiting page shows it as the step **Explain**.

- **It delays a Brief by 90 seconds at most.** Past that, the Brief opens and the explanation appears on the page when it is done. If the explanation fails or is skipped, the Brief opens right away without it.
- **Only repositories with the GitHub App installed.** The worker reads them through the App, not through a reviewer's account. A pull request added by its URL alone gets none, though a reviewer can still ask for one.
- **One for each Brief.** A failed one is not tried again on its own. A reviewer can ask for another from the pull request.
- **It holds the Brief's worker slot.** Other Briefs in the queue wait until it is done, up to 5 minutes, or 10 for a pull request explained in parts. A push to the pull request stops it.

Anyone whose push produces a Brief in a covered repository can therefore use a second run from the daily cap, and many more with a very large pull request. To keep that decision with reviewers, choose **On demand**.

### What each one costs

Each generation counts as one run toward the daily cap above, claimed before the provider is called. A second call, described below, counts as one more, and a pull request explained in parts counts one for each call. At the cap, none starts, and the worker logs `explanation.skip` with the reason `budget` ([observability.md](./observability.md#event-vocabulary)). An automatic one skipped at the cap is not queued for later. Asking for an explanation that already exists for the same revision, or joining one in progress, counts nothing. Neither does an automatic one after a push that leaves everything the provider would be sent as it was, such as a rebase onto a base that did not touch the same files: the worker stores the earlier automatic answer again with links to the new commits. A reviewer who asks on the new revision still gets, and pays for, a new one. The cap counts runs, not money, so set a spend limit at your provider too.

MergeBrief makes one generation call for a pull request that fits in one. It makes a second in one case only: the answer has no main point for the change the pull request's title names, or that point quotes code the pull request does not have. The second call sends the same request again with a line that asks for that change, and it is made only when the daily cap has a run left, the settings, the Connection and access are unchanged, the longer request still fits the limit below, and enough of the 5 minutes remains. When it is not made, or does no better, the first answer is stored. A second call that was counted and then never sent gives its run back. A failed or timed out call for the whole pull request is never repeated; it still counts and can still be billed. A model without a reasoning setting is the exception: OpenAI and OpenRouter refuse the request before the model runs, and the worker sends it again without that setting, inside the same run.

Each call sends at most 400,000 tokens and reserves 16,000 for the answer and its reasoning. Codex and Cursor take no such limit, so a longer answer from them is kept. One request stops after 5 minutes, both calls included. Waiting for an API provider's rate limit to clear comes on top when a reviewer asked for the explanation, up to another 5 minutes, and an explanation the provider never let through is not reported as one that may have been charged. The estimate counts one token for every two bytes it sends, which usually comes out higher than the provider's own count. A pull request over the limit is [explained in parts](#very-large-pull-requests). The limit is the same for every model, so one that reads less than 400,000 tokens can refuse a large pull request after the run is counted. OpenAI charges a higher rate for a request above 272,000 tokens.

### Very large pull requests

A pull request whose changes do not fit in one call is read in parts, each with its own call, and a last call sorts the changes into areas. A pull request that needs more than 40 parts, about 20 to 30 MB of changes, gets no explanation.

- **It counts one run for each part, plus one.** They are counted together before the first call. When the daily cap has no room for all of them, no part is explained and nothing is counted. OpenAI and Anthropic may by then have received every part to count its tokens, which is no run. When a provider takes more than 15 seconds to count one part, or all of them take more than 5 minutes, no part is explained either. An automatic explanation asked for when the cap is already used up sends them nothing. A pull request that needs more runs than the whole cap is never explained until you raise it.
- **The estimate names the number of calls.** `mergebrief explanation estimate` prints it with the tokens of every call but the last. The last one reads the answers of the others, so its size is not known before they are in.
- **Parts run side by side**, as many as [**Detail calls at once**](./generators.md#tune-how-a-brief-runs) allows, 8 unless you change it. The whole explanation stops after 10 minutes, and waiting for the provider's rate limit counts in that time. With the setting at 1 or 2, a pull request of many parts can run out of that time.
- **A failed part can be retried once.** A retry needs another run from the daily cap, enough time, unchanged settings and Connection, and access to the current revision. If the part still has no answer, the explanation names its files and each change group no other part explains. When fewer than half the parts could be explained, none is stored, and the calls already made still count.
- **The last call can also be retried once** under the same conditions. Without a successful last call, no explanation is stored.
- **One file too large for a part is not read.** The explanation names it. A pull request with no other code to read gets no explanation. When the rest then fits in one call, the explanation counts one run and gets no second call for a missed title.

### What leaves the instance

The provider receives the numbered comparison of the pull request with fixed instructions. In parts, each call receives its own share of the comparison, with only the change groups it holds files of, and the last one receives the answers of the others and the request below without the change groups, not the comparison. A file the Brief marks as generated throughout is sent as its path, status and line counts, without its contents. It is sent whole when the Brief gives any part of it a [risk flag marked Floor](../use/risk-flags.md), such as `adds-secret`. It also receives the request behind the change as the Brief stored it: the title, the description, the linked ticket's title and goal, the goals from the intent check, and the title and summary of each change group. It also gets the captions of the description's images, never the images, and the meanings of the product terms the request uses. Those meanings come from `.mergebrief/instructions.md`, `CONTEXT.md`, `GLOSSARY.md` and `docs/glossary.md`, read at the pull request's base commit. Text that looks like a credential is hidden first, and long request text is shortened. Private notes, drafts and discussion are never sent. Opening a Brief sends nothing to the provider, and neither does an estimate, which names the provider and model in the API and the CLI. The page does not show it: a click on **Explain this pull request** checks the estimate and starts the run. Before the call the worker checks access, the revision and these settings again. It never switches to another provider or model.

- **Claude Code, Codex and Cursor** use the login of the CLI on the worker's host, so no Connection is needed. The container image cannot run them. The CLI controls its own instructions, retries and usage, so the token limits above are estimates there.
- **OpenAI, Anthropic and OpenRouter** use the provider's active Connection. OpenAI and Anthropic count the tokens first, and a count over the limit stops the request. OpenRouter has no such count, so its request is held to the estimate, with data collection denied and fallback routing off. Keep the same OpenRouter restrictions in the API and worker configuration files.

An estimate is bound to the reviewer, the revision and the settings for five minutes, in the API process that made it. After five minutes or a restart, a request with it answers `explanation-estimate-expired`: ask for a new estimate. A requested explanation then waits up to an hour for a free worker before it ends as timed out. If a worker stops before it sends one, the page says it timed out after about ten minutes, and a reviewer can ask again.

### Stop them

Choose **Off** to stop new explanations and hide the stored ones. Every brief page then carries a line saying explanations aren’t turned on, which each reader can dismiss for the browser session. A waiting request stops before the next token count or paid call. OpenAI and Anthropic may already have received files to count their tokens. The worker checks the settings and the active Connection before each count, including retries. Moving from **Automatic** to **On demand** stops the automatic ones still waiting. An explanation already dispatched for generation runs to its end and counts.

Turning them off erases nothing. Deleting a pull request or its Brief removes its explanations. If the worker restarts during a call, the attempt counts as uncertain after 15 minutes and is not sent again on its own. The provider may have charged it, so check it against the provider's own record. A reviewer can ask again, which counts as another run.
