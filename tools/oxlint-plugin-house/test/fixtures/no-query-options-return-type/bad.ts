import { queryOptions, type UseQueryOptions } from "@tanstack/react-query";

export function buildViewerQueryOptions(): UseQueryOptions<string> {
  return queryOptions({ queryKey: ["viewer"], queryFn: () => "viewer" });
}

export const buildTokensQueryOptions = (): UseQueryOptions<string> =>
  queryOptions({ queryKey: ["tokens"], queryFn: () => "tokens" });

export const buildSpendQueryOptions = function (): UseQueryOptions<number> {
  return queryOptions({ queryKey: ["spend"], queryFn: () => 0 });
};
