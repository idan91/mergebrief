import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from "react";

import { END_WATCH_AHEAD_MARGIN, END_WATCH_EDGE_MARGIN } from "../consts";

export interface EndWatch {
  /** The list's scroller: the end is judged against its box. */
  viewportRef: RefObject<HTMLDivElement | null>;
  /** The text the rows answer; a new text's list starts unscrolled. */
  shownText: string | undefined;
  /** Changes whenever rows land, so the watch starts again on the new layout. */
  listKey: string;
  /** A next page can be asked for right now. */
  watching: boolean;
  onSeen: () => void;
}

export interface EndSeen {
  readonly endRef: RefObject<HTMLDivElement | null>;
  readonly trackScroll: (event: UIEvent<HTMLDivElement>) => void;
  readonly noteReaderMove: () => void;
}

/**
 * Calls `onSeen` when the element after the list's last row comes into view,
 * read from the laid-out page, never from a row's estimated height. Until the
 * reader moves the list, in view means inside its box, so a list opens on one
 * page even when it opens scrolled to its chosen row; after, it means within
 * one more list height, so the next page is on its way before the end comes
 * up. An observer reports only a change, so the watch starts again for every
 * `listKey` and each time `watching` comes back.
 */
export function useEndSeen({
  viewportRef,
  shownText,
  listKey,
  watching,
  onSeen,
}: EndWatch): EndSeen {
  const endRef = useRef<HTMLDivElement | null>(null);
  const reportSeen = useEffectEvent(onSeen);
  // The text the reader last moved the list in, and the one it sits scrolled
  // in. A scroll alone is not the reader's: the list scrolls itself to its
  // chosen row as it opens.
  const movedTextRef = useRef<string | undefined>(undefined);
  const [scrolledText, setScrolledText] = useState<string | undefined>(
    undefined,
  );
  const scrolled = shownText !== undefined && scrolledText === shownText;

  useEffect(() => {
    const end = endRef.current;
    if (!watching || end === null) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting === true) {
          reportSeen();
        }
      },
      {
        root: viewportRef.current,
        rootMargin: scrolled ? END_WATCH_AHEAD_MARGIN : END_WATCH_EDGE_MARGIN,
      },
    );
    observer.observe(end);

    return () => {
      observer.disconnect();
    };
  }, [listKey, watching, scrolled, viewportRef]);

  /** The reader's hand is on the list: a wheel, a pointer, a key that moves it. */
  function noteReaderMove(): void {
    movedTextRef.current = shownText;
  }

  /** Notes whether the reader has the list away from its top, for the text it shows. */
  function trackScroll(event: UIEvent<HTMLDivElement>): void {
    const moved = movedTextRef.current === shownText;
    const away = moved && event.currentTarget.scrollTop > 0;
    setScrolledText(away ? shownText : undefined);
  }

  return { endRef, trackScroll, noteReaderMove };
}
