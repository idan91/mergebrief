import { useRouter } from "@tanstack/react-router";
import clsx from "clsx";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  type InboxArchivedFilter,
  InboxArchivedFilters,
  PullRequestSources,
} from "types";

import { AccessibleLink } from "@web/components/AccessibleLink";
import { IconButton } from "@web/components/IconButton";
import { MarkLoader } from "@web/components/MarkLoader";
import { MarkLoaderTones } from "@web/components/MarkLoader/types";
import { Menu } from "@web/components/Menu";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import { isRerunHopeless } from "@web/utils/failure-class";
import { buildGithubPullUrl } from "@web/utils/github-pull-url";
import type { InboxItem } from "../../../../types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./RowActions.module.scss";
import { useRowActionsFacade } from "./useRowActionsFacade";
import { offersEveryPush, offersGenerate, openOnGithub } from "./utils";

export interface RowActionsProps {
  item: InboxItem;
  /** The view the row sits in: Archive in the Inbox, Unarchive in the archived view. */
  archived: InboxArchivedFilter;
  /** A restore is pending, so Archive waits for it. */
  archiveHeld: boolean;
  /** Every matching row is being read for a bulk action, so Delete waits. */
  deleteHeld: boolean;
  /** Page-level live region: the outcome of a copy, an archive or a regenerate. */
  onAnnounce: (message: string) => void;
  onArchived: (message: string, gone: readonly InboxItem[]) => void;
  /** The reviewer asked to delete this row; the list confirms and runs it. */
  onDelete: (item: InboxItem) => void;
  /** The reviewer asked to delete the repository's attachment branch; the list confirms and runs it. */
  onPurgeAttachments: (item: InboxItem) => void;
  /** The row left the list; the list decides where focus goes. */
  onRemoved: () => void;
  className?: string | undefined;
}

/**
 * The right-edge actions, in their own column so they never cover the title:
 * Open on GitHub when the repository is known, and a menu with Copy link,
 * Open on GitHub, Archive (Unarchive in the archived view), Delete where the
 * viewer may, and the attachment-branch purge on an admin's installation row.
 * Generate brief leads the
 * menu on a held head the viewer may push to; Regenerate leads it when
 * GitHub has commits the brief lacks, unless a repeat paste fails.
 * While the archive write is out, and after it until the list drops a row it
 * moved, `data-leaving` says so for the row to show, and the menu's button
 * shows the loader in place of its dots. A write that left the row in place
 * ends both when it answers; Archive stays held until the list is read again.
 * The words for it describe the menu's button, where focus is once the menu
 * has closed.
 */
export function RowActions({
  item,
  archived,
  archiveHeld,
  deleteHeld,
  onAnnounce,
  onArchived,
  onDelete,
  onPurgeAttachments,
  onRemoved,
  className,
}: RowActionsProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const href = router.buildLocation({
    to: "/repos/$repoId/pulls/$prNumber",
    params: { repoId: item.repoId, prNumber: String(item.prNumber) },
  }).href;
  const facade = useRowActionsFacade(
    item,
    archived,
    href,
    onAnnounce,
    onRemoved,
    onArchived,
  );
  const inArchive = archived === InboxArchivedFilters.ONLY;
  const archiveDisabled = facade.archivePending || archiveHeld;
  const leavingWords = inArchive
    ? t("home.inbox.actions.unarchiving")
    : t("home.inbox.actions.archiving");
  const leavingId = useId();
  const menuDescribedBy = facade.archiving ? leavingId : undefined;
  const githubUrl = buildGithubPullUrl(item.repoSlug, item.prNumber);
  // Regenerate takes the paste path, so only a url row can use it.
  const canRegenerate =
    item.behind &&
    item.source === PullRequestSources.URL &&
    githubUrl !== undefined &&
    !isRerunHopeless(item.generation);
  const deleteHeldReason = deleteHeld
    ? t("home.inbox.actions.deleteHeld")
    : undefined;
  const canGenerate = offersGenerate(item);
  const canSetEveryPush = offersEveryPush(item);
  const canPurgeAttachments =
    item.viewerCanDelete && item.source === PullRequestSources.INSTALLATION;

  return (
    <div
      className={clsx(className, styles["actions"])}
      data-leaving={facade.archiving}
      data-testid="inbox-row-actions"
    >
      {githubUrl === undefined ? null : (
        <AccessibleLink
          className={styles["link"]}
          href={githubUrl}
          target="_blank"
        >
          <Icon name={IconNames.GITHUB_LOGO} size={IconSizes.MD} />
          <ScreenReaderOnly>
            {t("home.inbox.actions.openOnGithub")}
          </ScreenReaderOnly>
        </AccessibleLink>
      )}
      {facade.archiving ? (
        <ScreenReaderOnly id={leavingId}>{leavingWords}</ScreenReaderOnly>
      ) : null}
      <Menu placement="bottom-end">
        <Menu.Trigger>
          <IconButton
            aria-describedby={menuDescribedBy}
            label={t("home.inbox.actions.more")}
            size="md"
            variant="ghost"
          >
            {facade.archiving ? (
              <MarkLoader
                testId="inbox-row-leaving"
                tone={MarkLoaderTones.MUTED}
              />
            ) : (
              <Icon name={IconNames.DOTS_THREE} size={IconSizes.MD} />
            )}
          </IconButton>
        </Menu.Trigger>
        <Menu.Content>
          {canGenerate ? (
            <Menu.Item
              disabled={facade.generating}
              glyph={<Icon name={IconNames.PLAY} size={IconSizes.MD} />}
              onSelect={facade.generate}
            >
              {t("home.inbox.actions.generate")}
            </Menu.Item>
          ) : null}
          {canRegenerate ? (
            <Menu.Item
              disabled={facade.regenerating}
              glyph={
                <Icon name={IconNames.ARROWS_CLOCKWISE} size={IconSizes.MD} />
              }
              onSelect={facade.regenerate}
            >
              {t("home.inbox.actions.regenerate")}
            </Menu.Item>
          ) : null}
          {canSetEveryPush ? (
            <Menu.Item
              checked={facade.everyPushOn}
              disabled={facade.everyPushPending}
              toggles
              onSelect={facade.toggleEveryPush}
            >
              {t("pulls.everyPush.label")}
            </Menu.Item>
          ) : null}
          <Menu.Item
            glyph={<Icon name={IconNames.COPY} size={IconSizes.MD} />}
            onSelect={facade.copyLink}
          >
            {t("home.inbox.actions.copyLink")}
          </Menu.Item>
          {githubUrl === undefined ? null : (
            <Menu.Item
              glyph={<Icon name={IconNames.GITHUB_LOGO} size={IconSizes.MD} />}
              onSelect={() => openOnGithub(githubUrl)}
            >
              {t("home.inbox.actions.openOnGithub")}
            </Menu.Item>
          )}
          <Menu.Item
            disabled={archiveDisabled}
            glyph={<Icon name={IconNames.ARCHIVE} size={IconSizes.MD} />}
            onSelect={facade.toggleArchive}
          >
            {inArchive
              ? t("home.inbox.actions.unarchive")
              : t("home.inbox.actions.archive")}
          </Menu.Item>
          {item.viewerCanDelete ? (
            <Menu.Item
              danger
              glyph={<Icon name={IconNames.TRASH} size={IconSizes.MD} />}
              unavailableReason={deleteHeldReason}
              onSelect={() => onDelete(item)}
            >
              {t("home.inbox.actions.delete")}
            </Menu.Item>
          ) : null}
          {canPurgeAttachments ? (
            <Menu.Item
              danger
              glyph={<Icon name={IconNames.IMAGE} size={IconSizes.MD} />}
              onSelect={() => onPurgeAttachments(item)}
            >
              {t("home.inbox.actions.purgeAttachments")}
            </Menu.Item>
          ) : null}
        </Menu.Content>
      </Menu>
    </div>
  );
}
