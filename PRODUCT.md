# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Reviewers.** Engineers who review a GitHub pull request and answer for the merge. They arrive from the Inbox or from the Entry comment on the pull request, read on a laptop or desktop, and work by keyboard as much as by pointer.
- **Authors.** Engineers who read the brief of their own pull request before marking it ready.
- **Operators.** The people who run a self-hosted instance: they register the GitHub App, set the model key and the spend cap, and use the Settings pages.
- **Coding agents and terminal users.** They run the same review loop through the `mergebrief` CLI and the skill. They do not use the web pages.

## Product Purpose

MergeBrief turns a GitHub pull request from a flat file list into a brief: the changes regrouped into Change-groups in a reading order, each with a plain-language summary, a Category and the facts worth a closer look. It exists so that a person can read a change as a story and answer for the merge.

It does not hunt for bugs, score the pull request or approve it.

Success is a reviewer who understands the change faster and can say what they read and how they handled each flag.

## Positioning

The self-hosted comprehension layer for code review. It organizes a review and never issues a verdict. It runs on the team's own infrastructure with the team's own model key, with no telemetry and no per-seat cost. Code is never stored; the diff goes only to the model provider the Operator chose.

## Operating Context

- The work starts on GitHub. A push reaches the instance as a webhook, a worker writes the brief, and the Entry comment on the pull request links to it. A reviewer can also paste a pull request URL on Home.
- The web app has three places: the Inbox (the pull requests waiting for the reviewer), the Brief page (one pull request), and Settings.
- Reviews and comments go back to GitHub as the reviewer who submits them.
- One deployment is one Docker Compose release: web, api, worker and Postgres.
- Reading happens mostly on a laptop or desktop next to GitHub and an editor. Phones are supported for triage and short reads.

## Capabilities and Constraints

- High-level explanation: what the pull request changes for the people who use the product, with links to the code behind each point. Off on a new instance until an Operator turns it on, because it spends model tokens.
- Change-groups in a reading order, foundations first, each with a Category from a fixed vocabulary.
- Risk Surface: facts per chunk such as `touches-auth` or `no-tests`. Never a verdict.
- Delta Brief: after new pushes, only what changed since the reviewer's last review.
- Intent check: what the pull request and its ticket say, compared with what the diff does.
- Receipt: a record of what the reviewer read and how they handled each flag.
- Read-through: a keyboard-led pass over the chunks in order.
- One dark theme. English only today; all copy goes through the i18n catalog.
- Domain terms are fixed in `CONTEXT.md` and `docs/glossary.md`. Interface copy uses those terms and no others.
- Every generated statement is marked as AI-inferred and links to the code it rests on.

## Brand Commitments

- Name: MergeBrief. The mark and wordmark are committed files under `apps/web/src/components/icons/` (`mergebrief-mark.svg`, `mergebrief-wordmark.svg`).
- Voice: plain words, full sentences, no verdicts and no praise. The product states facts and points at evidence.
- The visual system is recorded in `DESIGN.md` and is not restated here.

## Evidence on Hand

- A public demo at demo.mergebrief.com and the recording in `docs/media/delta-view.webp`.
- The documentation under `docs/`, published at docs.mergebrief.com.
- Test data for the browser suite under `apps/web/e2e/fixtures`.
- There are no customer quotes, usage numbers or benchmarks in the repository. Do not invent any.

## Product Principles

1. Comprehension, not judgement. The product organizes and explains. The reviewer decides.
2. Every claim shows its evidence. A summary, a flag or an explanation links to the lines behind it.
3. The reviewer's time is the scarce thing. Order by what matters, show only what changed since last time, and never make the reader hunt.
4. The keyboard is a first-class way to review.
5. It runs on the team's terms: their infrastructure, their model, their data.

## Accessibility & Inclusion

WCAG 2.2 AA is the working standard. The repository already holds tests for contrast, an automated axe sweep, forced colours, reduced motion and touch target size.
