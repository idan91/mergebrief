import type { ValueOf } from "types/utils";

export const ViewerStates = {
  SIGNED_IN: "signed-in",
  SIGNED_OUT: "signed-out",
  /** Not read yet, so the slot is empty; or the read failed and the slot shows the generic trigger. */
  UNKNOWN: "unknown",
} as const;

export interface SignedInViewer {
  readonly kind: typeof ViewerStates.SIGNED_IN;
  /** The viewer's GitHub user id; absent from an API older than this bundle. */
  readonly id?: string;
  readonly login?: string;
  readonly avatarUrl: string;
  /** The config lists this viewer as an Operator. */
  readonly operator: boolean;
  /** When this session signed in with GitHub, ISO 8601. */
  readonly signedInAt?: string;
}

export type ViewerState =
  | SignedInViewer
  | { readonly kind: typeof ViewerStates.SIGNED_OUT }
  | { readonly kind: typeof ViewerStates.UNKNOWN };

/** Who a browser session signed in as and when; a field the session read did not carry is absent. */
export interface ViewerSignIn {
  readonly id?: string;
  readonly login?: string;
  readonly signedInAtMs?: number;
}

/** How far a sign out reaches: this session, or every session of the viewer. */
export const SignOutScopes = {
  THIS_DEVICE: "this-device",
  EVERYWHERE: "everywhere",
} as const;
export type SignOutScope = ValueOf<typeof SignOutScopes>;

/** The sign-out confirm: whether it shows, which scope is in flight, and whether the last try failed. */
export interface SignOutFlow {
  readonly open: boolean;
  readonly pending: SignOutScope | undefined;
  readonly failed: boolean;
}
