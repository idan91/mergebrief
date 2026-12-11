# Sweeps and retention

## Retention (`src/stores/purge.ts`)

- `sweepAuditLog`: the audit log's only removal, instance-wide, unset by default, refusing any window under the 30-day floor (`RetentionFloorDays.AUDIT`, types) or over the 36,500-day ceiling (`RetentionCeilingDays.AUDIT`), whose cutoff is still a valid date.
- `sweepClosedPullRequests`: pull request retention, unset by default, one-day floor (`RetentionFloorDays.PULL_REQUEST`) and the same 36,500-day ceiling (`RetentionCeilingDays.PULL_REQUEST`). It reads only `pull_request.closed_at`: closing a PR arms nothing, so a row closed before the setting existed is swept like any other. It erases every row closed or merged before the operator's window, both scope worlds, batched 500 per transaction with one `delete` audit entry per installation or owner each batch erased from.

- Both windows are Instance settings (`stores/instance-settings/retention.ts`): `readStoredRetention` reads `pull-request-retention` and `audit-retention` from one reading, null for no row or a stored null. A value that does not parse, or sits under its floor or over its ceiling, reads as null, keep forever, and its key is named in `unreadableKeys` so the caller logs the key, never the value. `listRetentionSeeds` is the first-boot copy of the file's `retention` block.

## Credentials

- `sweepExpiredSessions`: session expiry, batched 500 per transaction.
- `sweepDeadCredentials`: a grant a dead token still holds once no session or live token uses it, by the same rule as `deleteOrphanedGrants`, and a grant over a day old that no row references, then every token revoked or expired over 30 days ago, batched 500 per transaction.
- Both credential sweeps hand each committed batch's orphaned grants to the caller's `OrphanedGrantSink`, so the worker revokes them at GitHub even when a later batch fails.
- `deleteUserCredentials` writes one `revoke-app-authorization` audit row with the counts.

## Other sweeps

- `sweepWebhookDeliveries`: every delivery past the 72-hour window, one statement.
- `purgeRetired` (the Connection store, `stores/connections/`): every `retired` Connection retired over 24 hours ago (`ConnectionLimits.RETIRED_RETENTION_MS`), one statement, instance-wide. A replaced or removed secret stays sealed that long only so the worker's output secret guard still scans for it; no other state is ever swept.
- `sweepStaleGenerationParts`: every generation part span whose newest part is over a week old, unless a live claim holds its head, one statement.
