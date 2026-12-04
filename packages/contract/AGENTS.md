# packages/contract: agent notes

## Invariants (enforced, don't weaken)

- **Placement test.** A shape a consumer needs to talk to the API over HTTP belongs here; a shape that exists inside one app stays in that app.
- **A payload field reuses the stored map.** It is typed by the same `types` map `persistence` types its column by, so the wire shape and the stored value share one spelling.
- **One owner per vocabulary.** A consumer imports the map, it never re-declares one. Where a consumer's shape legitimately differs, such as `apps/web`'s parsed `LastReviewComparison` with its `kind` discriminant, the difference is pinned with `Equals` against the shape here rather than mirrored by hand.

## Reader tolerance

An unknown value in a closed vocabulary never fails more than the smallest unit holding it. A browser tab opened before a server upgrade keeps working when the server starts sending a member the tab's code predates:

- an optional field with an unknown value is dropped and reads as absent, unless its absence carries a default meaning: then it reads as `unknown`, as a required field does;
- a required field with an unknown value reads as the web-only sentinel `unknown`, and the UI renders it neutrally: no badge, a generic line, never a crash and never a wrong specific label;
- one list item never fails its list because of a vocabulary value.

The CLI relays raw values and is outside this rule. A field added in release N stays optional to readers for one release.

## Wire error body

`parseApiErrorBody` is the one reader of the wire error body: every client resolves a `{ error, code }` through it, never by probing the fields itself.
