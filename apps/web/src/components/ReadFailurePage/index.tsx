import styles from "./ReadFailurePage.module.scss";

export interface ReadFailurePageProps {
  heading: string;
  /** Curated copy only: a raw server message would leak internals. */
  detail: string;
}

/** The screen a route shows when its own read failed. */
export function ReadFailurePage({ heading, detail }: ReadFailurePageProps) {
  return (
    <main className="main" id="main-content" tabIndex={-1}>
      <section className={styles["errorState"]}>
        <h1>{heading}</h1>
        <p>{detail}</p>
      </section>
    </main>
  );
}
