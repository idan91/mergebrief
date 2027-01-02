import { useCallback, useSyncExternalStore } from "react";

function readServerMatch(): boolean {
  return false;
}

/** Whether the media query matches; false during SSR and the hydrating render. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  const read = () => window.matchMedia(query).matches;

  return useSyncExternalStore(subscribe, read, readServerMatch);
}
