import { InstanceConfigKeys } from "types/instance-config";
import { AllowedListKinds, type AllowedListKind } from "./types";

export const LIST_KEY_BY_KIND = {
  [AllowedListKinds.USERS]: InstanceConfigKeys.ALLOWED_USERS,
  [AllowedListKinds.ACCOUNTS]: InstanceConfigKeys.ALLOWED_ACCOUNTS,
} as const satisfies Record<AllowedListKind, string>;
