import { useState } from "react";

import { AccessibleLink } from "../AccessibleLink";
import { AuthorChipSizes, type AuthorChipSize } from "./types";
import { buildAuthorLinks } from "./utils";
import styles from "./AuthorChip.module.scss";

export interface AuthorChipProps {
  /** The author's GitHub login, as GitHub sent it. */
  login: string;
  size?: AuthorChipSize;
  /** Off where the chip sits inside another link, such as an inbox row. */
  linked?: boolean;
}

/**
 * A pull request author: avatar and login, linked to their GitHub profile.
 * The avatar is decorative; the login names the link.
 */
export function AuthorChip({
  login,
  size = AuthorChipSizes.SM,
  linked = true,
}: AuthorChipProps) {
  const [failedLogin, setFailedLogin] = useState<string>();
  const links = buildAuthorLinks(login);
  if (links === undefined) {
    return (
      <span className={styles["chip"]} data-size={size}>
        <span className={styles["login"]}>{login}</span>
      </span>
    );
  }

  const showImage = links.avatarUrl !== undefined && failedLogin !== login;
  const initial = login.charAt(0).toUpperCase();
  const avatar = showImage ? (
    <img
      alt=""
      className={styles["avatar"]}
      decoding="async"
      src={links.avatarUrl}
      onError={() => {
        setFailedLogin(login);
      }}
    />
  ) : (
    <span aria-hidden="true" className={styles["avatar"]}>
      {initial}
    </span>
  );

  if (!linked) {
    return (
      <span
        className={styles["chip"]}
        data-size={size}
        data-testid="author-chip"
      >
        {avatar}
        <span className={styles["login"]}>{login}</span>
      </span>
    );
  }

  return (
    <AccessibleLink
      className={styles["chip"]}
      data-size={size}
      data-testid="author-chip"
      href={links.profileUrl}
      target="_blank"
    >
      {avatar}
      <span className={styles["login"]}>{login}</span>
    </AccessibleLink>
  );
}
