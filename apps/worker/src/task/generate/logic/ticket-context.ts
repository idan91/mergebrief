import {
  buildContextQuery,
  fetchContextSnippets,
  GitHubTransports,
  listReadableTrackers,
  NotionTransports,
  resolveTrackerReads,
  type ContextFetch,
  type JiraTransport,
  type NotionTransport,
  type SharedRootDeps,
  type TrackerCredentials,
  type TrackerRootDeps,
} from "brief-core";
import { resolveSiblingRepos } from "generators/stored-trackers";
import {
  findIssuesRepo,
  resolveEffectiveTrackers,
  type RepoName,
  type TrackerConfig,
} from "generators/trackers";
import type { Logger } from "logging";
import type { ConnectionRecheck } from "persistence";
import { ConnectionTypes } from "types/connections";
import { TicketTrackers } from "types/trackers";
import { createInstallationIssueApi } from "../../issue-api";
import type { ParsedGeneratePayload } from "../../payload";
import { acquireRepoConfig } from "../../repo-config";
import type { TicketContextInputs, TicketContextLoader } from "../types";
import { reportJiraRefusals, reportNotionRefusals } from "./tracker-refusals";

interface TransportBinding {
  readonly source: TicketContextInputs["source"];
  readonly locator: TicketContextInputs["locator"];
  readonly trackers: readonly TrackerConfig[];
  /** Runs on the viewer's grant, not the installation's. */
  readonly urlBox: boolean;
  readonly siblingRepos: boolean;
  readonly jira: JiraTransport | undefined;
  readonly requestCheck: ConnectionRecheck | undefined;
}

/**
 * GitHub's reach for one job. A url-box job runs on the viewer's grant: it
 * stays inside the PR's repo and is offered no deployment credential, so
 * the repo's settings cannot borrow the operator's Notion integration or
 * Jira token. An installation job reads its repo and `issuesRepo`, every
 * repo the installation reaches only where the instance allows sibling repos,
 * and no issue from a repository less widely visible than the pull request's.
 */
function bindTrackerTransports(
  binding: TransportBinding,
): TrackerRootDeps["transports"] {
  const issues = createInstallationIssueApi(binding.source);
  const pullRequestRepo = binding.locator;
  if (binding.urlBox) {
    const onlyRepos = [pullRequestRepo];
    return {
      github: GitHubTransports.INSTALLATION.create(issues, {
        onlyRepos,
        pullRequestRepo,
      }),
    };
  }

  const { notion, jira } = watchTrackerRefusals(
    NotionTransports.HTTP.create(),
    binding.jira,
    binding.requestCheck,
  );
  if (binding.siblingRepos) {
    const github = GitHubTransports.INSTALLATION.create(issues, {
      pullRequestRepo,
    });
    return { github, notion, jira };
  }
  const onlyRepos: RepoName[] = [pullRequestRepo];
  const issuesRepo = findIssuesRepo(binding.trackers);
  if (issuesRepo !== undefined) {
    onlyRepos.push(issuesRepo);
  }
  const github = GitHubTransports.INSTALLATION.create(issues, {
    onlyRepos,
    pullRequestRepo,
  });
  return { github, notion, jira };
}

/**
 * The tracker transports a job reads through: with `requestCheck`, a read the
 * vendor refuses the token for asks for that Connection's check again, so a
 * token revoked after its check stops reading `active`.
 */
function watchTrackerRefusals(
  notion: NotionTransport,
  jira: JiraTransport | undefined,
  requestCheck: ConnectionRecheck | undefined,
): { notion: NotionTransport; jira: JiraTransport | undefined } {
  if (requestCheck === undefined) {
    return { notion, jira };
  }
  return {
    notion: reportNotionRefusals(notion, () =>
      requestCheck(ConnectionTypes.NOTION),
    ),
    jira:
      jira &&
      reportJiraRefusals(jira, () => requestCheck(ConnectionTypes.JIRA)),
  };
}

/** Why a board is left out of a run's reads; a log names the reason, never the board. */
const NO_CONNECTION_IN_USE = "no Connection in use";

/**
 * The boards a run can read: a Notion or Jira board whose Connection the
 * claim did not open is left out alone and logged by its tracker type, so
 * the other boards and GitHub's issues still read.
 */
function dropBoardsWithoutConnection(
  trackers: readonly TrackerConfig[],
  credentials: TrackerCredentials | undefined,
  log: Pick<Logger, "warn">,
): TrackerConfig[] {
  const usable: TrackerConfig[] = [];
  for (const tracker of trackers) {
    const missing =
      (tracker.kind === TicketTrackers.NOTION &&
        credentials?.notion === undefined) ||
      (tracker.kind === TicketTrackers.JIRA && credentials?.jira === undefined);
    if (missing) {
      log.warn("generate: tracker skipped", {
        tracker: tracker.kind,
        reason: NO_CONNECTION_IN_USE,
      });
      continue;
    }
    usable.push(tracker);
  }
  return usable;
}

/**
 * The ticket context, fetched on first use and shared by every core: a rerun
 * that spends nothing fetches nothing. Fails open per provider and reports an
 * unreadable ticket rather than guessing.
 */
export function createTicketContextLoader(
  payload: ParsedGeneratePayload,
  inputs: TicketContextInputs,
): TicketContextLoader {
  const {
    deps,
    source,
    prInfo,
    locator,
    meta,
    linkFetch,
    trackerAccess,
    trackers: instanceTrackers,
    repoConfig,
    coreMessageLog,
    log,
  } = inputs;

  // Credentials come from the claim's Connections only: no tracker reads one from env.
  const root: SharedRootDeps = {
    env: {},
    trackers: instanceTrackers,
    ...trackerAccess,
  };
  let cached: ContextFetch | undefined;
  let contextLoad: Promise<ContextFetch> | undefined;
  const loadContext = (): Promise<ContextFetch> => {
    contextLoad ??= fetchTicketContext();
    return contextLoad;
  };
  async function fetchTicketContext(): Promise<ContextFetch> {
    const config = repoConfig ?? (await acquireRepoConfig(source, log));
    const trackers = resolveEffectiveTrackers(
      config?.settings,
      root.trackers ?? [],
    );
    const transports = bindTrackerTransports({
      source,
      locator,
      trackers,
      urlBox: payload.grantId !== undefined,
      siblingRepos: resolveSiblingRepos(
        deps.siblingRepos === true,
        instanceTrackers,
      ),
      jira: deps.jiraTransport,
      requestCheck: deps.requestConnectionCheck,
    });
    const usable = dropBoardsWithoutConnection(trackers, root.credentials, log);
    const reads = resolveTrackerReads(usable, {
      ...root,
      transports,
    });
    if (!reads.ok) {
      log.warn("generate: tracker read unavailable", {
        issues: reads.error.issues,
      });
    }
    const readable = reads.ok ? listReadableTrackers(reads.value) : [];

    const context = await fetchContextSnippets(
      buildContextQuery({
        title: meta.title,
        body: meta.body,
        branch: prInfo.headRef,
        repo: locator,
        trackers,
        readable,
        contextSources: root.contextSources,
      }),
      deps.buildContextProviders(linkFetch),
      coreMessageLog,
      { reads: reads.ok ? reads.value : {} },
    );
    const { primaryTicket } = context;
    if (primaryTicket?.status === "unread") {
      const { reference, reason } = primaryTicket;
      log.warn("generate: primary ticket unread", {
        tracker: reference.tracker,
        reason,
        key: reference.key === "" ? reference.url : reference.key,
      });
    } else if (primaryTicket !== undefined) {
      log.debug("generate: primary ticket read", {
        tracker: primaryTicket.snippet.tracker,
        key: primaryTicket.snippet.key,
      });
    }
    cached = context;
    return context;
  }

  loadContext.peek = () => cached;
  return loadContext;
}
