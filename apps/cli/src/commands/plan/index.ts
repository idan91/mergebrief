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
  buildSetPlanBody,
  parseChoice,
  parseExpectedVersion,
  parsePlanId,
  parseOutcome,
  parseQuestion,
  parseWording,
  PLAN_CHOICES,
  type SetPlanOptions,
} from "./schemas";

export function registerPlanCommands(
  program: Command,
  context: CommandContext,
): void {
  const plan = program
    .command("plan")
    .description("manage your private review plans");

  const list = plan
    .command("list")
    .description("read your private plans for one brief")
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

  registerPlanSet(plan, context);
  registerPlanClear(plan, context);
}

function registerPlanSet(plan: Command, context: CommandContext): void {
  const set = plan
    .command("set")
    .description(
      "record a private choice with --question, --outcome or --expected-version",
    )
    .argument("<number>", "PR number")
    .argument("<id>", "stable plan UUID", parsePlanId)
    .requiredOption("--choice <choice>", PLAN_CHOICES, parseChoice)
    .option(
      "--question <groupId>",
      "create for this change group",
      parseQuestion,
    )
    .option(
      "--outcome <resultId>:<outcomeId>",
      "create for this saved Combined outcome",
      parseOutcome,
    )
    .option(
      "--expected-version <n>",
      "update this plan version",
      parseExpectedVersion,
    )
    .option("--wording <text>", "your private wording", parseWording);
  addPinnedSpan(set).action(
    async (raw: string, id: string, options: BriefSpan & SetPlanOptions) => {
      const prNumber = parsePrNumber(raw);
      const payload = buildSetPlanBody(options);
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

function registerPlanClear(plan: Command, context: CommandContext): void {
  const clear = plan
    .command("clear")
    .description("clear one private plan")
    .argument("<number>", "PR number")
    .argument("<id>", "stable plan UUID", parsePlanId)
    .requiredOption(
      "--expected-version <n>",
      "clear this plan version",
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
