import type { LinkHTMLAttributes } from "react";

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
