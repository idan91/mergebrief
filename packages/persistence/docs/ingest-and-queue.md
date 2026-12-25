# Ingest, condition stamps and the queue

## `stores/ingest.ts`

The transactional webhook→upsert→enqueue boundary.

- Every trigger and approval takes the pull request's row lock before the head's generation row (`generation.md`).
- A trigger with no GitHub time, such as a review, naming a head that has a row and is not current counts for the current head. Naming a head with no row it keeps, since that push may have been lost, unless the review came before the current head's trigger.
- `queueMovedHead`: the worker's trigger for the head a run found its PR on, in case the push's webhook was lost. It goes through `triggerGeneration`'s own steps, only while the head the run left is still current, and carries over an owed Trigger approval and a Generate click no run has claimed.
- `requeueGenerateJob`: the worker's re-enqueue of the job a live claim turned away.
- `routeToLargePool`: moves a running job to the large pool's task under the same key (`generate-large`, or `recover-generation-large` for a recovery run), and stands down when an unlocked job already waits there.
- `scheduleClaimRecovery`: moves a head's `recover-generation` job past a live lease.
- `queueEntrySync`: the head's keyed `sync-entry` job (installation scope only, `ENTRY_SYNC_MAX_ATTEMPTS`).
- `recheckHeadsAtSha`: a status check's wake of every open PR in one repository whose current head at a SHA is held on a `bots` or `ci` item, or held, pending, or failed in a way graphile retries (transient, claims not spent), with its job locked by a run in flight (that run may end held on a check this report settles). It leaves a job that waits unlocked under the key as it is. Installation scope only; the PRs lock in id order and each is read again under its lock. A pending head's locked job gets a fresh job beside it, a waiting one keeps its `run_at`. Its job runs `STATUS_CHECK_RECHECK_DELAY_SECONDS` out, so a CI run's burst of reports collapses into one re-check.
- `triggerOnDemand`: a pusher's fresh run of an open PR's current head that failed in a way a rerun can help, with no stored brief, or that awaits its trigger with an approver named (claims reset, job replaced; an awaiting-trigger head also records the Trigger approval), or that trigger conditions hold (released to `pending`). Every head it queues is stamped `generate_requested_at`, so every run of that head skips the conditions. Installation scope only.
- `turnOnGenerateEveryPush`: stamps the PR's `generate_every_push_*` pair under its row lock and releases an open PR's held current head the same way (installation scope only). Turning it off is the tenant repository's plain row write.

## `stores/condition-stamps.ts`

Reads the PR row's sticky trigger-condition stamps, null as absent (`readConditionStamps`): `review_requested_met_at`, and `paths_met_at` CHECK-paired with `paths_met_digest`, the digest of the globs that matched. The tenant repository (`stores/tenant.ts`) writes them: `stampReviewRequestedMet` only over a null stamp, `stampPathsMet` only over another digest, both scope-fenced through the guarded row write and returning the row, written or as it was.

## `stores/queue.ts`

Holds every `graphile_worker.add_job` call this package makes, the job payload builder, and `readQueueJob`, the one read of graphile's job table. Ingest and `claimRun` (which queues the head's recovery job in the claim's transaction) both go through it, and so does the Connection store's `savePending`: `addConnectionCheckJob` queues one `check-connection` job per saved row, keyed `check-connection:<row id>`, due at once, with `CONNECTION_CHECK_MAX_ATTEMPTS` attempts. The store's `requestRecheck` queues the same task for the type's live row through `addConnectionRecheckJob`, keyed `check-connection:recheck:<type>`. The key is no limit by itself (graphile adds a job beside a locked one and resets one that failed before), so `requestRecheck` reads `readQueueJob` first and queues nothing while that job waits, runs or sits in a retry's backoff. A lock held past `CONNECTION_CHECK_STALE_LOCK_MS` (`lockAgeMs`, by the database clock) is a worker that died with the check, not a run: the request queues a new job beside it, since graphile frees such a lock only after four hours. Its payload (`CheckConnectionJobPayload`, `types`) is the row's id and the trace context, never anything of the secret, and it follows the same add-one-release, remove-the-next rule as `GenerateJobPayload`.

graphile runs lower priorities first. Every job is queued at 0 except an automatic explanation, which waits behind the briefs at 10. `queueAutomaticExplanation` takes a delay for a caller that runs the attempt itself: the job then starts only if that caller died. `promoteExplanationJob` moves it to 0 once a reviewer asks for the same explanation, and leaves a locked or spent job alone.
