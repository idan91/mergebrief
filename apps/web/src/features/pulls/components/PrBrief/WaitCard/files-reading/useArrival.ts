import { useState, type AnimationEvent } from "react";

import { FilesReadStates, type Arrival, type FilesReadState } from "./types";

const ARRIVED = "arrived";

/**
 * Marks the files that replace the shapes this page drew while their diff
 * loaded, so they ease in; files the page mounts with paint at once. The mark
 * goes when the fade ends: unhiding a `display: none` rail restarts every
 * animation still applied, so a lasting mark would replay the fade.
 */
export function useArrival(state: FilesReadState): Arrival {
  const [settling, setSettling] = useState(false);
  // Every pending read draws the shapes, whenever the page came to it.
  if (state === FilesReadStates.PENDING && !settling) {
    setSettling(true);
  }
  const endArrival = (event: AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) {
      setSettling(false);
    }
  };

  return { state: settling ? ARRIVED : undefined, endArrival };
}
