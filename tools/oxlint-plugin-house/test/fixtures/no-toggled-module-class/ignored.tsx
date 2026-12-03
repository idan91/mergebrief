import styles from "./Trigger.module.scss";
import other from "./other";

export interface TriggerProps {
  open: boolean;
  triggerClassName?: string | undefined;
}

export function Trigger({ open, triggerClassName }: TriggerProps) {
  const composed = triggerClassName
    ? `${styles["trigger"]} ${triggerClassName}`
    : styles["trigger"];

  return (
    <button className={composed} type="button">
      <span className={open ? other.open : other.closed} />
    </button>
  );
}
