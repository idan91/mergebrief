/** The signed-in viewer as the wire shows them, on the session and the Inbox. */
export interface ViewerView {
  /** The viewer's GitHub user id, decimal. */
  readonly id: string;
  readonly login: string | null;
  readonly avatarUrl: string;
}

/** What `GET /api/auth/session` answers for a live session. */
export interface AuthSessionResponse {
  readonly viewer: ViewerView;
  /** The config's `operators` list names this viewer. */
  readonly operator: boolean;
  /** When this session signed in with GitHub, ISO 8601. */
  readonly signedInAt: string;
}
