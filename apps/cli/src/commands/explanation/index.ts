import type { Command } from "commander";
import { ProductActionIds, ProductOperations, ProductQueryIds } from "contract";
import { CliError, ExitCodes } from "../../exit";
import type { BriefSpan, CommandContext } from "../../types";
import { addPinnedSpan } from "../options";
import { buildRequestPath } from "../request-path";
import { parsePrNumber, resolveRepoTarget } from "../target";
import { formatExplanation, type ExplanationOperationId } from "./display";
import { isExplanationId, MAX_ROW_ID } from "./ids";

const MAX_PR_NUMBER = 2_147_483_647;
const QUOTE_ID = /^[0-9a-f]{64}$/;

function parseExplanationPrNumber(raw: string): number {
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
    if (!isExplanationId(raw)) {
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

export function registerExplanationCommands(
  program: Command,
  context: CommandContext,
): void {
  const explanation = program
    .command("explanation")
    .description(
      "read or request the shared high-level explanation of one Brief",
    );

  function addCommand(
    name: string,
    description: string,
    id: ExplanationOperationId,
  ) {
    const command = explanation
      .command(name)
      .description(description)
      .argument("<number>", "PR number", parseExplanationPrNumber);
    addPinnedSpan(command);

    return command.action(
      async (prNumber: number, { base, head }: BriefSpan) => {
        const { client, repoId, io } = await resolveRepoTarget(context);
        const params = { repoId, prNumber };
        const span = { base, head };
        const method = ProductOperations[id].method;
        let path: string;
        if (id === ProductQueryIds.READ_EXPLANATION_EVIDENCE) {
          const { result } = command.opts<{ result: string }>();
          path = buildRequestPath(id, { ...params, resultId: result }, span);
        } else if (id === ProductQueryIds.READ_EXPLANATION_REQUEST) {
          const { attempt } = command.opts<{ attempt: string }>();
          path = buildRequestPath(id, { ...params, id: attempt }, span);
        } else {
          path = buildRequestPath(id, params, span);
        }

        const body =
          id === ProductActionIds.REQUEST_EXPLANATION
            ? { quoteId: command.opts<{ quote: string }>().quote }
            : undefined;
        const response = await client.request({ method, path, body });
        const output = io.json
          ? response.bodyText
          : formatExplanation(id, response.bodyText);
        io.stdout(output);
      },
    );
  }

  addCommand(
    "show",
    "show the current answer",
    ProductQueryIds.READ_EXPLANATION,
  );
  addCommand(
    "history",
    "list saved results",
    ProductQueryIds.READ_EXPLANATION_HISTORY,
  );
  addCommand(
    "evidence",
    "read the passages supporting a saved result",
    ProductQueryIds.READ_EXPLANATION_EVIDENCE,
  ).requiredOption(
    "--result <id>",
    "result ID from show or history",
    createIdParser("--result"),
  );
  addCommand(
    "estimate",
    "check limits and get a quote without starting a request",
    ProductQueryIds.ESTIMATE_EXPLANATION,
  );
  addCommand(
    "status",
    "check an attempt",
    ProductQueryIds.READ_EXPLANATION_REQUEST,
  ).requiredOption(
    "--attempt <id>",
    "attempt ID from request",
    createIdParser("--attempt"),
  );
  addCommand(
    "request",
    "request a high-level explanation (external write, may incur cost)",
    ProductActionIds.REQUEST_EXPLANATION,
  ).requiredOption("--quote <id>", "quote ID from estimate", parseQuote);
}
