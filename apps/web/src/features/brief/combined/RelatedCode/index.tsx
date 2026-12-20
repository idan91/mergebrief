import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedResult, VerifiedCaller } from "contract";
import { Button } from "@web/components/Button";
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

function RelatedResults({ scope, result }: RelatedCodeProps) {
  const { t } = useTranslation();
  const query = useQuery(buildRelatedQueryOptions(scope, result));
  const [active, setActive] = useState<string>();
  if (query.isPending) {
    return <p role="status">{t("combined.related.loading")}</p>;
  }
  if (!query.isSuccess) {
    return <p role="status">{t("combined.related.unavailable")}</p>;
  }
  return (
    <>
      {query.data.callers.map(({ symbol, before, after, use }) => {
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
        {query.data.gaps.map((gap) => (
          <p key={gap}>{t(`combined.related.${gap}`)}</p>
        ))}
      </div>
    </>
  );
}

export function RelatedCodePanel(props: RelatedCodeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles["related"]}>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("combined.related.title")}
      </Button>
      {open ? <RelatedResults {...props} /> : null}
    </div>
  );
}
