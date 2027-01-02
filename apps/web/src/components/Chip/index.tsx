import type { ComponentPropsWithRef } from "react";
import type { ValueOf } from "types/utils";
import clsx from "clsx";

import { Icon } from "../Icon";
import { IconNames, IconSizes } from "../Icon/types";
import styles from "./Chip.module.scss";

export const ChipElements = {
  BUTTON: "button",
  SPAN: "span",
} as const;
/** @public */
export type ChipElement = ValueOf<typeof ChipElements>;

export const ChipTones = {
  NEUTRAL: "neutral",
  WARNING: "warning",
  MUTED: "muted",
  CHANGED: "changed",
} as const;
export type ChipTone = ValueOf<typeof ChipTones>;

/** A filter chip is a control the reviewer presses; a fact chip states one thing about a row. */
export const ChipVariants = {
  FILTER: "filter",
  FACT: "fact",
} as const;
export type ChipVariant = ValueOf<typeof ChipVariants>;

export interface ChipBaseProps {
  tone?: ChipTone;
  variant?: ChipVariant;
}

export type ChipAsButtonProps = {
  as?: typeof ChipElements.BUTTON;
  /** Controlled toggle state → aria-pressed; never inferred from clicks. */
  pressed?: boolean;
} & ChipBaseProps &
  Omit<ComponentPropsWithRef<"button">, "disabled" | "aria-pressed">;

export type ChipAsSpanProps = {
  as: typeof ChipElements.SPAN;
} & ChipBaseProps &
  ComponentPropsWithRef<"span">;

export type ChipProps = ChipAsButtonProps | ChipAsSpanProps;

export function Chip(props: ChipProps) {
  if (props.as === ChipElements.SPAN) {
    const {
      as: Tag,
      tone = ChipTones.NEUTRAL,
      variant = ChipVariants.FILTER,
      className,
      ...rest
    } = props;
    return (
      <Tag
        {...rest}
        className={clsx(styles["chip"], className)}
        data-tone={tone}
        data-variant={variant}
      />
    );
  }

  const {
    as: element = ChipElements.BUTTON,
    tone = ChipTones.NEUTRAL,
    variant = ChipVariants.FILTER,
    pressed,
    className,
    children,
    type = "button",
    ...rest
  } = props;
  const Tag = element;
  return (
    <Tag
      {...rest}
      aria-pressed={pressed}
      className={clsx(styles["chip"], className)}
      data-tone={tone}
      data-variant={variant}
      type={type}
    >
      {pressed ? <Icon name={IconNames.CHECK} size={IconSizes.SM} /> : null}
      {children}
    </Tag>
  );
}
