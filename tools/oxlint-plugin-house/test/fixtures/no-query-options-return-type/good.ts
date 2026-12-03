import { queryOptions } from "@tanstack/react-query";

export function buildViewerQueryOptions() {
  return queryOptions({ queryKey: ["viewer"], queryFn: () => "viewer" });
}

export function readViewerKey(): readonly string[] {
  return buildViewerQueryOptions().queryKey;
}
