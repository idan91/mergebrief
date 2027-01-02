import type { ElementType, ReactNode } from "react";

export interface ScreenReaderOnlyProps {
  children: ReactNode;
  as?: ElementType;
  /** Set when the text is an `aria-describedby` target. */
  id?: string;
}

export function ScreenReaderOnly({
  children,
  as: Tag = "span",
  id,
}: ScreenReaderOnlyProps) {
  return (
    <Tag className="sr-only" id={id}>
      {children}
    </Tag>
  );
}
