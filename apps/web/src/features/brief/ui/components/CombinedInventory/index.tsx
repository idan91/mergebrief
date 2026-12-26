import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SearchInput } from "@web/components/SearchInput";
import { useReviewSession } from "@web/features/review/session";
import type { GroupView } from "../../../model/utils/view-model";
import type { JumpChunkFromSidebar } from "../BriefView/Sidebar/types";
import { SearchResults } from "./SearchResults";
import type { Inventory } from "./types";
import { findFiles, findGroups } from "./utils";
import styles from "./CombinedInventory.module.scss";

export interface CombinedInventoryProps {
  inventory: Inventory;
  jumpToChunk: JumpChunkFromSidebar;
  /** Draws change groups a search found as This PR draws them, with the match marked. */
  renderGroups: (groups: readonly GroupView[], match: string) => ReactNode;
  /** What This PR shows while nothing is searched for. */
  children: ReactNode;
}

/** The search over this PR's change groups and files, above the list it stands in for while it holds text. */
export function CombinedInventory({
  inventory,
  jumpToChunk,
  renderGroups,
  children,
}: CombinedInventoryProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dominants = useReviewSession((state) => state.dominants);
  const text = query.trim();
  const match = text.toLowerCase();
  const searching = match !== "";
  const groups = searching
    ? findGroups(t, inventory.groups, dominants, match)
    : [];
  const files = searching ? findFiles(inventory.files, match) : [];
  const count = groups.length + files.length;
  const status = searching ? t("brief.inventory.matches", { count }) : "";

  function clearSearch() {
    setQuery("");
    inputRef.current?.focus();
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    const clear =
      event.key === "Escape" && query !== "" && !event.nativeEvent.isComposing;
    if (clear) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
    }
  }

  return (
    <div className={styles["inventory"]}>
      <div className={styles["bar"]}>
        <div className={styles["search"]}>
          <SearchInput
            label={t("brief.inventory.search")}
            placeholder={t("brief.inventory.hint")}
            clearLabel={t("brief.inventory.clear")}
            inputRef={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={clearSearch}
            onKeyDown={handleKey}
          />
        </div>
      </div>
      <div className="sr-only" role="status">
        {status}
      </div>
      {searching ? (
        <SearchResults
          complete={inventory.complete}
          files={files}
          groups={groups}
          jumpToChunk={jumpToChunk}
          query={text}
          renderGroups={renderGroups}
        />
      ) : (
        children
      )}
    </div>
  );
}
