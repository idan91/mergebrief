# Review submit and post-now (enforced, don't weaken)

- **A submit holds the write limiter.** While a submit runs, octokit's per-token write limiter, which GraphQL reads share, is occupied about one second per draft, so a viewer-token GraphQL read issued mid-submit queues behind it.
