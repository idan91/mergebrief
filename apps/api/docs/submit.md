# Review submit and post-now (enforced, don't weaken)

- **A submit holds the write limiter.** While a submit runs, octokit's per-token write limiter, which GraphQL reads share, is occupied about one second per request, and a request attaches up to `THREADS_PER_REQUEST` drafts, so a viewer-token GraphQL read issued mid-submit queues behind it.
- **Unanswered threads cost the whole pending review.** When a request for several threads fails without a refusal, any of them may have landed. The submit deletes the review, and only once GitHub confirms that does it open a new one and attach the drafts one to a request. It never adds to a review whose threads it cannot account for: that posts a comment twice.
