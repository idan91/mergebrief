import type { Command } from "commander";
import {
  ProductActionIds,
  ProductQueryIds,
  type ClearReviewPlanBody,
} from "contract";
import type { BriefSpan, CommandContext } from "../../types";
import { addPinnedSpan } from "../options";
import { buildRequestPath } from "../request-path";
import { passthroughGet } from "../session-read/run";
import { runSessionOperation } from "../session-write/run";
import { parsePrNumber, resolveRepoTarget } from "../target";
import {
  buildSetBody,
  parseExpectedVersion,
  parseGroup,
  parseNote,
  parseOutcome,
  parseSavedId,
  type SetSavedOptions,
} from "./schemas";

export function registerSavedCommands(
  program: Command,
  context: CommandContext,
): void {
  const saved = program
    .command("saved")
    .description("manage the changes you saved for later");

  const list = saved
    .command("list")
    .description("read the changes you saved for later on one brief")
    .argument("<number>", "PR number");
  addPinnedSpan(list).action(async (raw: string, { base, head }: BriefSpan) => {
    const prNumber = parsePrNumber(raw);
    const { client, repoId, io } = await resolveRepoTarget(context);
    const path = buildRequestPath(
      ProductQueryIds.READ_REVIEW_PLANS,
      { repoId, prNumber },
      { base, head },
    );
    await passthroughGet(client, path, io);
  });

  registerSavedSet(saved, context);
  registerSavedClear(saved, context);
}

function registerSavedSet(saved: Command, context: CommandContext): void {
  const set = saved
    .command("set")
    .description(
      "save a change with --group or --outcome, or replace its note with --expected-version",
    )
    .argument("<number>", "PR number")
    .argument("<id>", "saved item UUID", parseSavedId)
    .option("--group <groupId>", "save this change group", parseGroup)
    .option(
      "--outcome <resultId>:<outcomeId>",
      "save this outcome of the explanation",
      parseOutcome,
    )
    .option(
      "--expected-version <n>",
      "update this version; leaving out --note removes the note",
      parseExpectedVersion,
    )
    .option("--note <text>", "your private note", parseNote);
  addPinnedSpan(set).action(
    async (raw: string, id: string, options: BriefSpan & SetSavedOptions) => {
      const prNumber = parsePrNumber(raw);
      const payload = buildSetBody(options);
      const { client, repoId, io } = await resolveRepoTarget(context);
      await runSessionOperation(
        client,
        {
          id: ProductActionIds.SET_REVIEW_PLAN,
          params: { repoId, prNumber, id },
          span: { base: options.base, head: options.head },
          payload,
        },
        io,
      );
    },
  );
}

function registerSavedClear(saved: Command, context: CommandContext): void {
  const clear = saved
    .command("clear")
    .description("remove one saved change")
    .argument("<number>", "PR number")
    .argument("<id>", "saved item UUID", parseSavedId)
    .requiredOption(
      "--expected-version <n>",
      "remove this version",
      parseExpectedVersion,
    );
  addPinnedSpan(clear).action(
    async (
      raw: string,
      id: string,
      { base, head, expectedVersion }: BriefSpan & ClearReviewPlanBody,
    ) => {
      const prNumber = parsePrNumber(raw);
      const { client, repoId, io } = await resolveRepoTarget(context);
      await runSessionOperation(
        client,
        {
          id: ProductActionIds.CLEAR_REVIEW_PLAN,
          params: { repoId, prNumber, id },
          span: { base, head },
          payload: { expectedVersion } satisfies ClearReviewPlanBody,
        },
        io,
      );
    },
  );
}
