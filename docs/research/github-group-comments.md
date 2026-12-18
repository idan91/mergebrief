# Which GitHub surfaces can carry a group conversation?

A Change-group can span several files. GitHub can carry the discussion in one PR-wide message, or give it a resolvable thread on one path. **None of the four surfaces has a native multi-file thread anchor.** A [review][reviews] can collect threads across paths, but each [thread][thread] has one path, its own replies and its own resolution state.

## Where the conversation lives

GitHub shows reviews and general comments on [Conversation][tabs]. File and line discussions also appear in [Files changed][ui]. The table describes GitHub.com’s documented behavior, without a live write to a repository.

| Surface | Placement | When others see it | Replies and resolution | Read back and edit |
| --- | --- | --- | --- | --- |
| Review body | One summary per review | [Submit immediately or hold as pending][create-review] | Follow up in the PR timeline. The [body][review] has no thread ID or independent resolution per section. | [Get][get-review] or [update][edit-review] by review ID. Editing replaces the summary. |
| PR conversation comment | Standalone timeline entry | [Immediate issue comment][create-issue], outside any review | Another timeline comment. [IssueComment][issue] has no review-thread reply or resolution fields. | [List][list-issues] by PR number and [edit][edit-issue] by issue comment ID. |
| File comment | One changed file, no line | [Single comment or part of a review][ui] | [Reply and resolve][ui] on that file’s thread | [List][list-comments] by PR and [edit][edit-comment] by review comment ID. |
| Line thread | One line or range on one diff path | [Single comment or part of a review][ui] | [Reply and resolve][ui] on that range’s thread | [List][list-comments] by PR and [edit][edit-comment] by review comment ID. |

## What batching supports

- **Single comment.** [REST create review comment][single] takes a commit SHA, path and body. For a file, set `subject_type: file` and omit the line. For a line, specify the line and side, adding the start coordinates for a range.
- **One request to create a review.** [REST review creation][create-review] accepts a body and `comments[]`. Omitting `event` leaves the review pending. Each comment supports line coordinates, but the schema lists no `subject_type`. GraphQL’s [review input][add-review] takes [draft threads][draft] without a `subjectType` field. Neither schema documents a way to specify a file thread in that array. Omission alone cannot establish how REST handles an undocumented payload.
- **Several writes, one submission.** GraphQL’s [addPullRequestReviewThread][add-thread] accepts a pending review ID, path, body and [`subjectType: FILE`][subject]. It requires a line for `LINE`. [Submit the review][submit] by ID with an event. GitHub’s [review UI][ui] also batches both kinds of comments.

## Identity and permissions

[REST review comments][list-comments] have their own `id` and `node_id` plus the parent `pull_request_review_id`. A [REST reply][reply] targets the root comment ID. GraphQL exposes [`PullRequest.reviewThreads`][pr] with a distinct [thread ID][thread], comments, `isResolved`, `isOutdated` and viewer permissions. A [GraphQL reply][graph-reply] takes the thread ID and can join a pending review.

[Repository readers][readers] can comment. [Resolution][ui] is available to the PR author or someone with write access. Fine-grained REST tokens need Pull requests read for [reviews][reviews] and [review comments][list-comments], or write for [review][create-review] and [comment][single] creation. [Issue comment reads][list-issues] and [writes][create-issue] accept the corresponding Issues or Pull requests permission. The [review][review], [review comment][comment] and [issue comment][issue] expose `viewerCanUpdate` for the acting user.

## Pushes and retries

- **New commits.** An [issue comment][create-issue] has no commit target. A [review][create-review] records a commit, and a push can [dismiss approval][approval] under repository rules. A change to a [commented line][single] can make it outdated. GitHub exposes [original and current lines][thread]. The file subject has no line, and the schema gives no guarantee about following renames or deletions.
- **Uncertain writes.** The REST create endpoints above document validation or spam failures (`422`) and no idempotency key. GraphQL describes [`clientMutationId`][add-thread] as an identifier without promising deduplication. Separate writes have no documented rollback guarantee. After a timeout, reading the [review state][get-review] and [its comments][by-review] can reveal earlier successes. Matching text alone cannot establish exactly-once delivery.
- **Rate limits.** GitHub documents [REST retry delays][rest-retry] and [GraphQL errors][graph-retry], including HTTP 200 responses with errors. Honor `Retry-After` or the rate-limit reset time when applicable. Repeated secondary limits call for bounded exponential backoff.

[tabs]: https://docs.github.com/en/pull-requests/reference/pull-requests
[ui]: https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/commenting-on-a-pull-request
[readers]: https://docs.github.com/en/pull-requests/concepts/giving-reviews
[approval]: https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request
[reviews]: https://docs.github.com/en/rest/pulls/reviews
[create-review]: https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request
[get-review]: https://docs.github.com/en/rest/pulls/reviews#get-a-review-for-a-pull-request
[edit-review]: https://docs.github.com/en/rest/pulls/reviews#update-a-review-for-a-pull-request
[by-review]: https://docs.github.com/en/rest/pulls/reviews#list-comments-for-a-pull-request-review
[list-issues]: https://docs.github.com/en/rest/issues/comments#list-issue-comments
[create-issue]: https://docs.github.com/en/rest/issues/comments#create-an-issue-comment
[edit-issue]: https://docs.github.com/en/rest/issues/comments#update-an-issue-comment
[single]: https://docs.github.com/en/rest/pulls/comments#create-a-review-comment-for-a-pull-request
[list-comments]: https://docs.github.com/en/rest/pulls/comments#list-review-comments-on-a-pull-request
[edit-comment]: https://docs.github.com/en/rest/pulls/comments#update-a-review-comment-for-a-pull-request
[reply]: https://docs.github.com/en/rest/pulls/comments#create-a-reply-for-a-review-comment
[issue]: https://docs.github.com/en/graphql/reference/issues#object-issuecomment
[pr]: https://docs.github.com/en/graphql/reference/pulls#object-pullrequest
[review]: https://docs.github.com/en/graphql/reference/pulls#object-pullrequestreview
[comment]: https://docs.github.com/en/graphql/reference/pulls#object-pullrequestreviewcomment
[thread]: https://docs.github.com/en/graphql/reference/pulls#object-pullrequestreviewthread
[add-review]: https://docs.github.com/en/graphql/reference/pulls#input-object-addpullrequestreviewinput
[draft]: https://docs.github.com/en/graphql/reference/pulls#input-object-draftpullrequestreviewthread
[add-thread]: https://docs.github.com/en/graphql/reference/pulls#input-object-addpullrequestreviewthreadinput
[subject]: https://docs.github.com/en/graphql/reference/pulls#enum-pullrequestreviewthreadsubjecttype
[graph-reply]: https://docs.github.com/en/graphql/reference/pulls#input-object-addpullrequestreviewthreadreplyinput
[submit]: https://docs.github.com/en/graphql/reference/pulls#input-object-submitpullrequestreviewinput
[rest-retry]: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
[graph-retry]: https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api
