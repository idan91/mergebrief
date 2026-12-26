import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SearchInput } from "@web/components/SearchInput";
import type {
  JumpChunkFromSidebar,
  JumpFromSidebar,
} from "../BriefView/Sidebar/types";
import { RelatedResults } from "../../../combined/RelatedCode";
import { InventoryDisclosure } from "./InventoryDisclosure";
import { InventoryLinks } from "./InventoryLinks";
import { InventoryFile } from "./InventoryFile";
import type { Inventory } from "./types";
import styles from "./CombinedInventory.module.scss";

export interface CombinedInventoryProps {
  inventory: Inventory;
  jumpToGroup: JumpFromSidebar;
  jumpToChunk: JumpChunkFromSidebar;
  /** Keep the existing This PR group list and phone progress when browsing. */
  children?: ReactNode;
}

export function CombinedInventory({
  inventory,
  jumpToGroup,
  jumpToChunk,
  children,
}: CombinedInventoryProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const term = query.trim().toLowerCase();
  const searching = term !== "";
  const files = searching
    ? inventory.files.filter((file) => file.search.includes(term))
    : inventory.files;
  const groups = searching
    ? inventory.groups.filter((group) => group.search.includes(term))
    : inventory.groups;
  const count = files.length + groups.length;
  const countLabel = inventory.related
    ? "brief.inventory.changedMatches"
    : "brief.inventory.matches";
  const status = searching ? t(countLabel, { count }) : "";
  const showFiles = files.length > 0;
  const showGroups = searching || children === undefined;

  const links = showGroups
    ? groups
    : inventory.overview.filter((entry) => entry.additional);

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
    <>
      <div className={styles["inventory"]}>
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
        <div role="status">{status}</div>
        {inventory.complete ? null : <p>{t("brief.inventory.partial")}</p>}
        {showFiles ? (
          <InventoryDisclosure
            key={String(searching)}
            label={t("brief.inventory.files", { count: files.length })}
            searching={searching}
            renderRows={() => (
              <ul className={styles["list"]}>
                {files.map((file) => (
                  <InventoryFile
                    key={file.path}
                    file={file}
                    jumpToChunk={jumpToChunk}
                  />
                ))}
              </ul>
            )}
          />
        ) : null}
        <InventoryLinks
          groups={links}
          jumpToGroup={jumpToGroup}
          searching={searching}
        />
        {inventory.related ? (
          <section hidden={!searching} aria-label={t("combined.related.title")}>
            {searching ? <h3>{t("combined.related.title")}</h3> : null}
            <RelatedResults
              key={inventory.related.result.id}
              scope={inventory.related.scope}
              result={inventory.related.result}
              term={term}
            />
          </section>
        ) : null}
      </div>
      {showGroups ? null : children}
    </>
  );
}
