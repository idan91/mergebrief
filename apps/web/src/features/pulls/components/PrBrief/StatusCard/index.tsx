import { EmptyBlock, type EmptyBlockProps } from "@web/components/EmptyBlock";
import styles from "./StatusCard.module.scss";

interface StatusCardProps extends Omit<EmptyBlockProps, "heading"> {
  heading: string;
  headingId: string;
  testId?: string | undefined;
}

export function StatusCard({
  heading,
  headingId,
  testId,
  ...block
}: StatusCardProps) {
  return (
    <section
      aria-labelledby={headingId}
      className={styles["panel"]}
      data-testid={testId}
    >
      <EmptyBlock {...block} heading={<h1 id={headingId}>{heading}</h1>} />
    </section>
  );
}
