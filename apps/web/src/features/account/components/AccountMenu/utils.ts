/** Matches `@media (hover: none)`: touch screens, with or without a hardware keyboard. */
export const HOVERLESS_QUERY = "(hover: none)";

export function openReleaseNotes(url: string | undefined): void {
  if (url === undefined) {
    return;
  }
  window.open(url, "_blank", "noreferrer");
}
