import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";

import { buildViewerQueryOptions } from "../queries";
import type { ViewerState } from "../types";

interface WrapperProps {
  children: ReactNode;
}

/** Runs the hook over a cached session, or an unread one when no viewer is given. */
export function mountWithViewer<Value>(
  useHook: () => Value,
  viewer?: ViewerState,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (viewer !== undefined) {
    client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  }
  function Wrapper({ children }: WrapperProps) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return renderHook(useHook, { wrapper: Wrapper });
}
