import type { ChangeGroupCategory } from "types";
import { useReviewSession } from "@web/features/review/session";
import type { GroupView } from "../../../../model/utils/view-model";
import { resolveDominantCategory } from "../utils";

export function useDominantCategory(
  group: GroupView,
): ChangeGroupCategory | undefined {
  return useReviewSession((state) =>
    resolveDominantCategory(state.dominants, group),
  );
}
