import type { Command } from "commander";
import {
  ALLOWED_ID_PATTERN,
  ProductActionIds,
  ProductOperations,
  ProductQueryIds,
} from "contract";
import { CliError, ExitCodes } from "../../exit";
import type { BriefSpan, CommandContext } from "../../types";
import { addPinnedSpan } from "../options";
import { buildRequestPath } from "../request-path";
import { parsePrNumber, resolveRepoTarget } from "../target";
import { formatCombined, type CombinedOperationId } from "./display";

const MAX_ROW_ID = 9_223_372_036_854_775_807n;
const MAX_PR_NUMBER = 2_147_483_647;
const QUOTE_ID = /^[0-9a-f]{64}$/;

function parseCombinedPrNumber(raw: string): number {
  const number = parsePrNumber(raw);
  if (number < 1 || number > MAX_PR_NUMBER) {
    throw new CliError(
      ExitCodes.USAGE,
      `PR number must be between 1 and ${MAX_PR_NUMBER}`,
    );
  }
  return number;
}

function createIdParser(flag: string) {
  return (raw: string): string => {
    const valid = ALLOWED_ID_PATTERN.test(raw) && BigInt(raw) <= MAX_ROW_ID;
    if (!valid) {
      throw new CliError(
        ExitCodes.USAGE,
        `${flag} requires a positive decimal ID up to ${MAX_ROW_ID}`,
      );
    }
    return raw;
  };
}

function parseQuote(raw: string): string {
  if (!QUOTE_ID.test(raw)) {
    throw new CliError(
      ExitCodes.USAGE,
      "--quote requires 64 lowercase hexadecimal digits",
    );
  }
  return raw;
}

export function registerCombinedCommands(
  program: Command,
  context: CommandContext,
): void {
  const combined = program
    .command("combined")
    .description("read or request a shared Combined answer for one Brief");

  function addCommand(
    name: string,
    description: string,
    id: CombinedOperationId,
  ) {
    const command = combined
      .command(name)
      .description(description)
      .argument("<number>", "PR number", parseCombinedPrNumber);
    addPinnedSpan(command);

    return command.action(
      async (prNumber: number, { base, head }: BriefSpan) => {
        const { client, repoId, io } = await resolveRepoTarget(context);
        const params = { repoId, prNumber };
        const span = { base, head };
        const method = ProductOperations[id].method;
        let path: string;
        if (id === ProductQueryIds.READ_COMBINED_EVIDENCE) {
          const { result } = command.opts<{ result: string }>();
          path = buildRequestPath(id, { ...params, resultId: result }, span);
        } else if (id === ProductQueryIds.READ_COMBINED_REQUEST) {
          const { attempt } = command.opts<{ attempt: string }>();
          path = buildRequestPath(id, { ...params, id: attempt }, span);
        } else {
          path = buildRequestPath(id, params, span);
        }

        const body =
          id === ProductActionIds.REQUEST_COMBINED
            ? { quoteId: command.opts<{ quote: string }>().quote }
            : undefined;
        const response = await client.request({ method, path, body });
        const output = io.json
          ? response.bodyText
          : formatCombined(id, response.bodyText);
        io.stdout(output);
      },
    );
  }

  addCommand("show", "show the current answer", ProductQueryIds.READ_COMBINED);
  addCommand(
    "history",
    "list saved results",
    ProductQueryIds.READ_COMBINED_HISTORY,
  );
  addCommand(
    "evidence",
    "read the passages supporting a saved result",
    ProductQueryIds.READ_COMBINED_EVIDENCE,
  ).requiredOption(
    "--result <id>",
    "result ID from show or history",
    createIdParser("--result"),
  );
  addCommand(
    "estimate",
    "check limits and get a quote without starting a request",
    ProductQueryIds.ESTIMATE_COMBINED,
  );
  addCommand(
    "status",
    "check an attempt",
    ProductQueryIds.READ_COMBINED_REQUEST,
  ).requiredOption(
    "--attempt <id>",
    "attempt ID from request",
    createIdParser("--attempt"),
  );
  addCommand(
    "request",
    "request a Combined answer (external write, may incur cost)",
    ProductActionIds.REQUEST_COMBINED,
  ).requiredOption("--quote <id>", "quote ID from estimate", parseQuote);
}
