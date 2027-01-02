# Coding standards

Three rules here are judgment calls instead of fixed answers: when to split support out of a file, which support filename to use or whether to colocate instead, and which verb a function name starts with. Make the call, say why in the PR description, and expect a reviewer who disagrees to argue it there.

## File shape

- Two rules in this section are judgment calls, the split signals and the support-name list: review asks what changes together and what a caller must understand, and the shapes below are the defaults that answer that most often. Everything else here binds as written, casing and Zod placement included.
- A lean domain file stays a file. One that grows types, consts or utils becomes a folder with `index.ts` as the main file and `types.ts`, `consts.ts`, `utils.ts`, `schemas.ts` beside it.
- A grouping folder holds peers and has no `index.ts`; callers import the member. Support two peers share sits at folder level.
- Default support names: `index`, `types`, `consts`, `utils`, `schemas`, `logic/`. A domain-specific filename is better where it names the thing the file owns, and colocation is better where splitting would scatter one decision; either choice is argued in the PR, not in a comment. In source `helpers.ts` is `utils.ts` and `constants.ts` is `consts.ts`; `helpers.ts` stays legal under `test/`.
- The first outside import or the third type is the signal to open `types.ts`; the same signal opens `consts.ts` and `utils.ts`. These are the point to ask the question, not a threshold that decides it.
- `logic/` opens where the main file only orchestrates and the steps are worth naming. React trees use a facade hook or `utils.ts` instead.
- Never a grouping folder with one member; a folder whose one file is its `index.ts` or `index.tsx` entry is fine. Support two members share hoists to the nearest common owner.
- A test mirrors the file it tests, and a component's test takes the component's name (`Button/Button.test.tsx` tests `Button/index.tsx`). A large task's tests may split per concern into a folder named after the task.
- A test never depends on the real date staying the same while it runs. `house/no-load-time-day` refuses a day read while a test file loads.
- Folder names are plural for peers, singular for one thing split into parts.
- api, worker and cli follow this shape; the axis is React versus not, never app versus package. Tests stay per member.
- Casing: kebab-case for every file and folder. The only exceptions are PascalCase component files and folders and camelCase `use*` hooks. Existing names are renamed on their own ticket.
- Zod schemas live beside their owner, the route, operation, store or script that parses with them. A `schemas.ts` serves one owner; duplicated wire bounds share one module at the closest common owner (`apps/api`'s `routes/wire-bounds.ts`). `packages/brief-core/src/types.ts` is the domain contract and keeps its schemas.

## Types and values

- Strict TS: no `any`, no bare `as`. Zod or type guards at boundaries; tests are exempt from the bare-`as` ban.
- No `enum`: `as const` maps plus `ValueOf<T>`. Keys SHOUT_CASE, string values kebab-case. Map names are PascalCase and plural, the `ValueOf` type singular: `const PullRequestSources = {...} as const; type PullRequestSource = ValueOf<typeof PullRequestSources>`.
- An enum-like map and its `ValueOf` type live in `types.ts`. `z.enum` reads the map, never a literal union.
- A const map's keys are SHOUT_CASE by default. A map keyed by an existing vocabulary map's values uses that map's members as computed keys (`{ [BadgeVariants.OPEN]: "brief.stateBadge.open" }`), never the values retyped. An object that follows a contract, such as an interface, an HTTP response or a stored row, keeps that contract's casing: camelCase for our own shapes, the source's casing for anything else.
- Until release, a stored shape only moves forward: a change to what an artifact body or row holds migrates the existing data to the new shape, and no reader keeps code for an older one.
- Absence: `undefined` means absent. `null` appears only where a wire or DB shape carries it, converted at the boundary. Parse failure and refusal return `Result`. A function never returns both `null` and `undefined`. Loose `== null` is banned; `eqeqeq` holds it.
- An exported function whose return is an object shape, or a union of shapes, annotates it with a named type declared separately; `T`, `T[]`, `Promise<T>` and `T | undefined` over a primitive or an already-named `T` stay inline. Internals infer, and so do a component's `use*Facade` hook and drizzle's column groups. `house/named-return-type` holds it.
- Expected failures return `Result`; `throw` is for programmer and infra errors. Six edge contracts throw on purpose and each is named in its member's `AGENTS.md`: api's `ApiError` classes at the HTTP layer, the generator's `generate()` after construction returned `Result`, the worker's transient job failures so graphile retries, persistence's `ScopeViolationError` for a row outside the caller's scope, apps/web's reads over `request`, which throw `ApiError` as TanStack Query expects, and docs-site's link rule and anchor check so a bad link fails the VitePress build.
- Magic numbers become a named const or token. No one-letter locals: `house/no-one-letter-local` holds declarations and catch bindings in source; review holds parameters, test files and the files its override exempts.

## Functions and naming

- Function names start with a verb and name what comes back: `getSocketAddress`, `deriveAttentionItems`, `shapeSubmitComment`, `resolveBriefSearch`, `parseGeneratePayload`. Not `socketAddress`, not `commentOf`, not `withoutDiffRows`. Which verb is the author's call: pick the one that tells the caller what the function does, and expect review to argue about it rather than a rule to decide it. Route factories keep `xxxRoute` / `xxxRoutes`. The rule covers arrow consts and test helpers (`stub*`, `make*`).
- Names use the domain's own nouns; no invented shorthand. Generic type parameters get descriptive names, not bare `T`, when more than one is in play.
- Before introducing a name, search CONTEXT.md and the code: a name that already means something else (`useReviewActions`, `LineTarget`, "landing page") is taken. Name a module for the mechanism it implements (`scroll-to-target`), not a metaphor for it.
- A working name is replaced by its CONTEXT.md term before the first PR that uses it, and the old name joins the list `house/no-retired-term` reads.
- A name tells a reader who knows only CONTEXT.md and the call site what it holds and why it exists. A type name answers "of what?" without its folder or file: it carries the domain object that owns the value (the group, the chunk, the pull request), also when the folder already says so. `RowCell` fails, a cell of which row? `InboxRowCell` passes. A boolean policy flag names the requirement in domain nouns (`requiresInstallation`), never the check it runs or the status it answers. A value with a known shape gets a literal or template type, not `string`.
- A function reads in one screen; about 60 lines is the signal to split, not a cap. A component whose logic sits above a wall of JSX splits into sub-components; a hook longer than one screen splits into sub-hooks or pure functions.
- Blank lines separate a function's logical steps (parse, guard, act, respond). A function with none is a wall; one with a blank line between every statement is noise. Group by step, not by line.
- In source, no expression nests more than two calls; tests are not held to it. A declarative builder counts as one call however its links and nested builders are written: a zod schema, a drizzle query, a commander registration. A call that computes a value inside one still counts. A compound boolean or computed return value gets a named const first. A condition earns that const when it carries arithmetic, combines a call with another clause, or carries operands from more than one source (`const recentlyFetched = Date.now() - cached.fetchedAt < MIN_AGE_MS`). A lone predicate call (`isFileGitHubAnchor(anchor)`, `ids.has(id)`) is already a name and stays inline, and so do a single comparison and a two-clause guard on one value.

## Logging and comments

- Every log line earns its level: `error` is operator-actionable now; `warn` is degraded or suspicious, alertable on sustained rate; `info` is a terse operational signal; otherwise `debug` or delete the line. First-class `evt` names come only from the taxonomy table in `docs/self-host/observability.md`.
- Default to no comment, also in a file or folder whose neighbours are full of them: most new files end with none. Before committing, read every comment line the diff adds and delete each one a reader of the code could do without. A comment earns its place only by stating a constraint the code cannot show, concisely, at the owner it constrains: a real invariant, a status contract, an ordering guarantee, a browser bug. A rationale essay, a provenance block, or a restatement of the line below it does not, and those get deleted rather than shortened, because a one-line restatement is still a line between the reader and the code. Two rules hold the volume, catching different failures: `house/comment-run` caps one block at eight content lines, and `house/comment-density` caps a file at 40% comment, which is the shape a file takes when every statement gets its own one-liner. A block that genuinely earns more takes a scoped `oxlint-disable` with its reason. Comments carry no em-dash, and no row of dashes as a banner (`house/no-banner-comment`).

## Review conduct

- Review by re-deriving, not by agreeing. Form your own read of a diff before reading the author's, then name the disagreements as reasoning gaps. A finding you believe is wrong gets a reply explaining why, not a compliance fix; a question is not a change request.
- One finding means a sweep: before replying to a review comment, fix every occurrence in the stack.
