import { memo, type ReactNode } from "react";

interface BaseProps {
  id: string;
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <span>{children}</span>;
}

export function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return <body>{children}</body>;
}

export const Body = memo(function Body(props: { text: string }) {
  return <p>{props.text}</p>;
});

export const Context = ({ id, label }: BaseProps & { label: string }) => (
  <span id={id}>{label}</span>
);

export const Lead = memo(({ label }: { label: string }) => <b>{label}</b>);

export function Footer() {
  return <Eyebrow>x</Eyebrow>;
}
