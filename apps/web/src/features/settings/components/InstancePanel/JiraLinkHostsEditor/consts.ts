import { DnsLabelRules, JiraSiteRules } from "types";

import { ApiErrorCodes } from "@web/data/apiFetch";
import type { ListNotice } from "../allowed-lists/types";
import type { HostListCopy } from "../HostList/types";
import type { ValueSaveCopy } from "../value-save/types";

/** Between two host names on the summary line. */
export const HOSTS_JOINER = ", ";

export const LINK_HOSTS_COPY: HostListCopy = {
  legend: "instance.key.jiraLinkHosts",
  hint: "instance.jiraLinkHosts.hint",
  hostLabel: "instance.jiraLinkHosts.hostLabel",
  removeHost: "instance.jiraLinkHosts.removeHost",
  addHost: "instance.jiraLinkHosts.addHost",
};

const LINK_HOSTS_INVALID: ListNotice = {
  key: "pulls.briefError.jira-link-hosts-invalid",
};

/** The list never loosens the guard, so no lock applies to it. */
export const LINK_HOSTS_SAVE_COPY: ValueSaveCopy = {
  invalid: LINK_HOSTS_INVALID,
  refusals: { [ApiErrorCodes.JIRA_LINK_HOSTS_INVALID]: LINK_HOSTS_INVALID },
};

/** A host name as the server checks one: two labels or more, lowercased before the test. */
export const LINK_HOST_PATTERN = new RegExp(
  `^(?:${DnsLabelRules.PATTERN}\\.)+${DnsLabelRules.PATTERN}$`,
);

/** A host on the domain Jira Cloud sites live on, which is a site and never a custom domain. */
export const ATLASSIAN_HOST_PATTERN = new RegExp(
  `(?:^|\\.)${JiraSiteRules.CLOUD_DOMAIN.replaceAll(".", "\\.")}$`,
);
