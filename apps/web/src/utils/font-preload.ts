import type { LinkHTMLAttributes } from "react";

/** A head link that fetches one of the app's own woff2 files before the stylesheet asks for it. */
export function buildFontPreload(
  href: string,
): LinkHTMLAttributes<HTMLLinkElement> {
  return {
    rel: "preload",
    as: "font",
    type: "font/woff2",
    href,
    crossOrigin: "anonymous",
  };
}
