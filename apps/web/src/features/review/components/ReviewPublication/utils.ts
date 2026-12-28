import { formatDisplayPath } from "brief-core/hidden-chars";
import { DiffSides } from "types";
import type { ReviewPublicationData } from "../../publication/types";

export function formatDestination(
  comment: ReviewPublicationData["comments"][number],
): string {
  const { filePath, startLine, endLine, side } = comment;
  const path = formatDisplayPath(filePath);
  const end = endLine ?? startLine;
  if (end === undefined) {
    return path;
  }
  let prefix = "";
  if (side === DiffSides.NEW) {
    prefix = "+";
  }
  if (side === DiffSides.OLD) {
    prefix = "-";
  }
  if (
    startLine !== undefined &&
    comment.startSide !== undefined &&
    comment.startSide !== side
  ) {
    const start = comment.startSide === DiffSides.OLD ? "-" : "+";
    return `${path}:${start}${startLine}-${prefix}${end}`;
  }
  const range =
    startLine !== undefined && startLine !== end
      ? `${startLine}-${end}`
      : String(end);
  return `${path}:${prefix}${range}`;
}
