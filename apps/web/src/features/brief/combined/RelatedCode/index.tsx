import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedResult, VerifiedCaller } from "contract";
import { Button, ButtonVariants } from "@web/components/Button";
import { buildRelatedQueryOptions } from "../queries";
import type { CombinedScope } from "../types";
import { buildFileRangeQueryOptions, isFileRangeReadable } from "../../queries";
import { FileRangeResultKinds } from "../../model/expansion/types";
import styles from "./RelatedCode.module.scss";

interface RelatedCodeProps {
  scope: CombinedScope;
  result: CombinedResult;
}

export interface CallerLinesProps {
  scope: CombinedScope;
  use: VerifiedCaller["use"];
}
function CallerLines({ scope, use }: CallerLinesProps) {
  const { t } = useTranslation();
  const params = { ...use, repoId: scope.repoId, prNumber: scope.prNumber };
  const options = buildFileRangeQueryOptions(params);
  const query = useQuery({
    ...options,
    queryKey: [...options.queryKey, scope.viewerId, "caller"],
    enabled: isFileRangeReadable(params),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  if (query.isLoading) {
    return <p role="status">{t("combined.related.loading")}</p>;
  }
  const range =
    query.isSuccess && query.data.kind === FileRangeResultKinds.READY
      ? query.data.range
      : undefined;
  if (
    !range ||
    range.ref !== use.ref ||
    range.path !== use.path ||
    range.from !== use.from ||
    range.to !== use.to
  ) {
    return <p role="status">{t("combined.related.unavailable")}</p>;
  }
  return (
    <pre>
      <code>{range.lines.join("\n")}</code>
    </pre>
  );
}

export interface RelatedResultsProps extends RelatedCodeProps {
  term?: string;
}

export function RelatedResults({ scope, result, term }: RelatedResultsProps) {
  const { t } = useTranslation();
  const query = useQuery({
    ...buildRelatedQueryOptions(scope, result),
    enabled: term !== "",
  });
  const [active, setActive] = useState<string>();
  if (term === "") {
    if (active !== undefined) {
      setActive(undefined);
    }
    return null;
  }
  if (query.isPending) {
    return <p role="status">{t("combined.related.loading")}</p>;
  }
  if (!query.isSuccess) {
    return <p role="status">{t("combined.related.unavailable")}</p>;
  }
  const callers = term
    ? query.data.callers.filter(({ use, symbol, after }) =>
        [use.path, symbol, after.path].some((value) =>
          value.toLowerCase().includes(term),
        ),
      )
    : query.data.callers;
  if (active !== undefined && !callers.some(({ use }) => use.path === active)) {
    setActive(undefined);
  }
  return (
    <div className={styles["related"]}>
      {callers.map(({ symbol, before, after, use }) => {
        const selected = active === use.path;
        return (
          <div key={use.path}>
            <p>
              {t("combined.related.change", {
                symbol,
                from: before.value,
                to: after.value,
                path: after.path,
              })}
            </p>
            <Button
              aria-expanded={selected}
              onClick={() => setActive(selected ? undefined : use.path)}
            >
              {t("combined.related.use", { path: use.path, line: use.from })}
            </Button>
            {selected ? <CallerLines scope={scope} use={use} /> : null}
          </div>
        );
      })}
      <div role="status">
        {callers.length === 0 && !query.data.gaps.length ? (
          <p>{t("combined.related.empty")}</p>
        ) : null}
        {query.data.gaps.map((gap) => (
          <p key={gap}>{t(`combined.related.${gap}`)}</p>
        ))}
      </div>
    </div>
  );
}

export function RelatedCodePanel(props: RelatedCodeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles["related"]}>
      <Button
        variant={ButtonVariants.GHOST}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t("combined.related.title")}
      </Button>
      {open ? <RelatedResults {...props} /> : null}
    </div>
  );
}
