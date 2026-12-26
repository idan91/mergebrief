import type { RepoView } from "contract";
import {
  useId,
  useMemo,
  useLayoutEffect,
  useState,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";

import { describeRepositoryMatches, findRepositoryMatches } from "./utils";
import type { RepositoryPickerProps } from "./index";

// Safari can end composition before dispatching its confirmation key.
const IME_KEY_CODE = 229;

export function useRepositoryPickerFacade(props: RepositoryPickerProps) {
  const { repos, text, onType, onSelect, inputRef, loading, full, failed } =
    props;
  const { t } = useTranslation();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const unavailable = full || loading || failed || repos.length === 0;
  const results = useMemo(
    () => findRepositoryMatches(unavailable ? [] : repos, text),
    [unavailable, repos, text],
  );
  const message = describeRepositoryMatches(
    t,
    props,
    open ? results : undefined,
  );
  const options = results.matches.map((repo) => ({
    repo,
    id: `${listId}-${repo.repoId}`,
  }));
  const expanded = open && options.length > 0;
  const selected = cursor ?? results.suggestion?.repoId;
  const index = options.findIndex(({ repo }) => repo.repoId === selected);
  const active = expanded ? options[index] : undefined;
  const activeId = active?.id;

  useLayoutEffect(() => {
    if (activeId !== undefined) {
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeId]);

  function close() {
    setOpen(false);
    setCursor(undefined);
  }

  function select(repo: RepoView) {
    if (inputRef.current?.matches(":disabled")) {
      return;
    }
    close();
    inputRef.current?.focus();
    onSelect(repo);
  }

  function type(value: string) {
    setOpen(true);
    setCursor(undefined);
    onType(value);
  }

  function pressKey(event: KeyboardEvent<HTMLInputElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === IME_KEY_CODE
    ) {
      return;
    }
    if (event.key === "Escape" || event.key === "Tab") {
      close();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (active) {
        select(active.repo);
      }
      return;
    }
    const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    if (!arrow || options.length === 0) {
      return;
    }
    event.preventDefault();
    setOpen(true);
    const next =
      event.key === "ArrowDown"
        ? (options[index + 1] ?? options[0])
        : (options[index - 1] ?? options.at(-1));
    setCursor(next?.repo.repoId);
  }

  return {
    listId,
    expanded,
    unavailable,
    message,
    options,
    activeId,
    select,
    type,
    pressKey,
    close,
    show: () => setOpen(true),
  };
}
