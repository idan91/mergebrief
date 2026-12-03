import { memo, type ReactNode } from "react";

export interface EyebrowProps {
  children: ReactNode;
}

export function Eyebrow({ children }: EyebrowProps) {
  return <span>{children}</span>;
}

export interface BodyProps {
  text: string;
}

export const Body = memo(function Body({ text }: BodyProps) {
  return <p>{text}</p>;
});

export function Footer() {
  return <Eyebrow>x</Eyebrow>;
}
