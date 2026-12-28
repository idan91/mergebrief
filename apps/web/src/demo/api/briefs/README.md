# The demo's example brief

These files are the demo build's example. It is based on two real pull requests of this project, combined into one: the first let a reviewer sign out everywhere, and the second replaced its menu row with a dialog. The demo shows them as the two revisions of `idan91/mergebrief` #625, "feat: Sign Out Of One Device Or Everywhere". The browser tests keep their own fixture set in `apps/web/e2e/fixtures` and never read this folder.

Always use the combined version. The first pull request alone shows an Account menu with two sign-out rows, which the product no longer has. Never regenerate one file on its own: the briefs, the explanations, the marks and the diffs all name the same three commits.

`index.test.ts` runs the product's own readers over the files here and holds their line totals to the patches. `answers.test.ts` holds every passage of code an explanation quotes to the diff. Neither checks a chunk's line ranges one by one.

## The two revisions

| Revision | What it holds                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------ |
| 1        | The endpoint that ends every session, and a "Sign out everywhere" row under "Sign out"           |
| 2        | The same endpoint, and one "Sign out" row that opens a dialog: Cancel, Everywhere or This device |

The second pull request was merged a day after the first, with unrelated changes between them. The base here is the code right before the second one, with the first one taken off. Revision 1 puts the first back, and revision 2 adds the second. The code of each revision is code the project had. The base was put together for the demo, and two of its lines were set by hand: a generated fingerprint and a count in a test. The three commits exist in no public repository.

## Where each part comes from

| File                                         | Source                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| `rev-1.diffs.json`, `rev-2.diffs.json`       | The diff from the base to each revision, one entry per file. Unedited.               |
| `rev-1-to-2.diffs.json`                      | The diff between the two revisions. Unedited.                                        |
| `rev-1.brief.json`                           | The brief MergeBrief wrote for revision 1.                                           |
| `rev-2.brief.json`                           | The brief MergeBrief wrote for revision 2, starting from revision 1's, as on a push. |
| `rev-1-to-2.marks.json`                      | The lines that changed between the revisions, as the product computes them.          |
| `rev-1-to-2.narrative.json`                  | What changed between the revisions, as MergeBrief wrote it.                          |
| `rev-1.explanation.json`, `rev-2.explanation.json` | The high-level explanation MergeBrief wrote for each revision.                 |

The product's own code wrote the briefs, the narrative and the explanations with Claude Opus 5.6. Their text is unedited.

## What was changed or written by hand

- **Generation stamp.** The files were generated through a subscription CLI, which the demo must not present as a deployed setup. The briefs, the narrative and the explanations name an API provider instead, with the same model.
- **Times.** The explanations carry the demo's own dates.
- **Title and description.** Written for the combined pull request from the two real descriptions, one description per revision.
- **Ticket.** Written for the demo, with no key and the tracker's home page for an address. The real tickets covered more than these two changes.
- **Repository, branch and number.** The pull requests were opened in a private repository. The example is shown under this one.
- **Conversation.** The threads and reviews in `../fixtures.ts` are written for the demo. The people and the review bot in them are made up.
