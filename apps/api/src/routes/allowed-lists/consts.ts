import { InstanceConfigKeys } from "types/instance-config";
import { AllowedListKinds, type AllowedListKind } from "./types";

/** The Instance setting each list is stored under. */
export const LIST_KEY_BY_KIND = {
  [AllowedListKinds.USERS]: InstanceConfigKeys.ALLOWED_USERS,
  [AllowedListKinds.ACCOUNTS]: InstanceConfigKeys.ALLOWED_ACCOUNTS,
} as const satisfies Record<AllowedListKind, string>;
