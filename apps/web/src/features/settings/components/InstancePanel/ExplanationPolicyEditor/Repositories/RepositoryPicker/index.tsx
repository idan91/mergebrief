import type { RepoView } from "contract";
import { useId, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { DropdownOption } from "@web/components/Dropdown/Option";

import { useRepositoryPickerFacade } from "./useRepositoryPickerFacade";
import styles from "./RepositoryPicker.module.scss";

export interface RepositoryPickerProps {
  repos: readonly RepoView[];
  text: string;
  onType: (text: string) => void;
  onSelect: (repo: RepoView) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  loading: boolean;
  failed: boolean;
  full: boolean;
  onRetry: () => void;
}

export function RepositoryPicker(props: RepositoryPickerProps) {
  const { t } = useTranslation();
  const label = t("instance.explanation.picker.label");
  const picker = useRepositoryPickerFacade(props);
  const statusId = useId();
  const controls = picker.expanded ? picker.listId : undefined;
  const canRetry = props.failed && !props.loading && !props.full;

  const canClear = picker.unavailable && props.text !== "";

  function clearSearch() {
    picker.close();
    props.inputRef.current?.focus();
    props.onType("");
  }

  function retry() {
    props.inputRef.current?.focus();
    props.onRetry();
  }

  const results = picker.options.map(({ repo, id }) => {
    const active = picker.activeId === id;
    return (
      <DropdownOption
        key={repo.repoId}
        id={id}
        active={active}
        selected={active}
        tickable={false}
        tabIndex={-1}
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => picker.select(repo)}
      >
        {repo.fullName}
      </DropdownOption>
    );
  });

  return (
    <div className={styles["picker"]}>
      <label className={styles["field"]}>
        {label}
        <input
          role="combobox"
          readOnly={picker.unavailable}
          aria-disabled={picker.unavailable}
          aria-describedby={statusId}
          aria-expanded={picker.expanded}
          aria-controls={controls}
          aria-autocomplete="list"
          aria-activedescendant={picker.activeId}
          ref={props.inputRef}
          value={props.text}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => picker.type(event.target.value)}
          onKeyDown={picker.pressKey}
          onClick={picker.show}
          onBlur={picker.close}
        />
      </label>
      <span role="status" id={statusId}>
        {picker.message}
      </span>
      {canClear ? (
        <Button onClick={clearSearch}>
          {t("instance.explanation.picker.clear")}
        </Button>
      ) : null}
      {canRetry ? (
        <Button onClick={retry}>
          {t("instance.explanation.picker.retry")}
        </Button>
      ) : null}
      {picker.expanded ? (
        <div
          className={styles["options"]}
          role="listbox"
          aria-label={label}
          id={picker.listId}
        >
          {results}
        </div>
      ) : null}
    </div>
  );
}
