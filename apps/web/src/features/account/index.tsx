// Curated feature entry: the Account menu, mounted in every Header's end slot,
// the viewer's sign-out sync and title reload the root route runs, the
// viewer's login, and who the session signed in as and when.
export { AccountMenu, type AccountMenuProps } from "./components/AccountMenu";
export { useReloadOnViewerChange } from "./hooks/useReloadOnViewerChange";
export { useSyncViewerOnSignOut } from "./hooks/useSyncViewerOnSignOut";
export { useViewerId } from "./hooks/useViewerId";
export { useViewerLogin } from "./hooks/useViewerLogin";
export { useViewerSignIn } from "./hooks/useViewerSignIn";
export type { ViewerSignIn } from "./types";
