# apps/web data layer

A write a user action fires also follows `apps/web/docs/mutations.md`.

## Requests

- `data/apiFetch` is the transport under `data/request`'s `request` / `requestText` (isomorphic: SSR forwards the viewer's cookie to the API over HTTP, through the SAME authz gate). Only a route outside the contract's operation table, or a caller that reads the raw response (the upload's `Retry-After`), calls it directly.
- `QUICK_READ` makes the api give up on a GitHub outage early. Pass it only from a page that then runs `useAskAgain` (`hooks/useAskAgain`): the PR page's loader, and `loadInbox` while no list is on screen. A list on screen waits an outage out, so a search or a filter never costs the reader their list. The hook asks a fixed number of times, only while `gaveUpEarly` says so, and its last ask is an ordinary read. Never pass it with a write.

## Parsing

- A one-off guard private to a single operation stays beside the operation, not in `schemas.ts`. URL search params and text grammars (diffs, markdown, headers) stay hand-written.
- A read over `request` hands it the schema directly. A `parse*` wrapper exists only for a caller that parses outside `request`, and calls `parseWithSchema` (`utils/parse-with-schema`).
- The exported type stays a hand-written interface, and the test pins `Equals<z.output<typeof schema>, Interface>`. A transform returns its literal `satisfies Interface`, never an annotated return, or the pin compares the interface with itself. Optional fields are `.exactOptional()` and `.readonly()` matches the interface.
- A REQUIRED closed-vocabulary field, or an optional one whose absence carries a default meaning, reads through `buildOpenEnumSchema(Map)` (`utils/open-enum`), so a member this bundle predates reads as `UnknownValues.UNKNOWN` and the interface widens the field with `UnknownValue`. Every renderer of such a field gives `unknown` a neutral rendering (`packages/contract/AGENTS.md`, Reader tolerance).
- Route tests that seed the query cache BYPASS the wire parsers. Pair them with queryFn-level tests against realistic wire bodies; a wrong parser can otherwise ship green.
