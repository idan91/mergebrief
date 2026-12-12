/** A removal waiting on its confirmation: what the dialog says, and the control that asked. */
export interface RemovalAsk {
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  /** Focus returns here when the removal is kept. */
  readonly opener: HTMLElement;
}
