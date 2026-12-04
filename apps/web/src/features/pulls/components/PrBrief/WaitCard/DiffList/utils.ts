import { LAST_FILE_HEIGHT_PROPERTY } from "./consts";

/**
 * A ref for the list of files. Publishes the last file's height on the box
 * around the list, whose bottom padding is the room that file leaves under
 * it, so the page ends with the last file under the track and its lines
 * still on screen. A filter changes which file is last, so the rows are
 * watched too.
 */
export function trackLastFileHeight(
  list: HTMLUListElement | null,
): (() => void) | undefined {
  const box = list?.parentElement ?? null;
  if (list === null || box === null) {
    return undefined;
  }

  const publish = () => {
    const last = list.lastElementChild;
    if (last === null) {
      return;
    }
    const { height } = last.getBoundingClientRect();
    box.style.setProperty(LAST_FILE_HEIGHT_PROPERTY, `${String(height)}px`);
  };
  // A change inside the last file can shorten it, and a shorter file needs
  // more room in the very layout that shortens it. A resize is only heard
  // after that layout, when the browser has already pulled the page's end
  // up. So the room goes back to its widest, a one-row file's, before the
  // file is measured again.
  const recount = () => {
    box.style.removeProperty(LAST_FILE_HEIGHT_PROPERTY);
    publish();
  };
  const sizes = new ResizeObserver(publish);
  const changes = new MutationObserver(recount);
  const watchLastFile = () => {
    sizes.disconnect();
    changes.disconnect();
    const last = list.lastElementChild;
    if (last !== null) {
      sizes.observe(last);
      changes.observe(last, { childList: true, subtree: true });
    }
  };
  const rows = new MutationObserver(() => {
    watchLastFile();
    recount();
  });
  rows.observe(list, { childList: true });
  watchLastFile();

  return () => {
    sizes.disconnect();
    changes.disconnect();
    rows.disconnect();
    box.style.removeProperty(LAST_FILE_HEIGHT_PROPERTY);
  };
}
