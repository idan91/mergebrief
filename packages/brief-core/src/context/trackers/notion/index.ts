import { TicketTrackers } from "types/trackers";
import type { Tracker } from "../types";
import { createNotionRead } from "./read";
import { canonicalizeNotionUrl, collectNotionReferences } from "./references";

export const notionTracker: Tracker<typeof TicketTrackers.NOTION> = {
  kind: TicketTrackers.NOTION,
  collectReferences: collectNotionReferences,
  canonicalizeUrl: canonicalizeNotionUrl,
  createRead: createNotionRead,
};

export { createNotionRead } from "./read";
export { NotionTransports, type NotionTransport } from "./transport";
