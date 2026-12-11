import { ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { createRecheckFailureLog } from "../src/connections/recheck-failure";
import { captureLogger } from "./generate/helpers";

describe("a failed ask for a Connection's check", () => {
  it("names the Connection and carries the error as a structured field", () => {
    const log = captureLogger();

    createRecheckFailureLog(log.logger)(
      new Error("queue unavailable"),
      ConnectionTypes.NOTION,
    );

    expect(log.readLines()).toEqual([
      expect.objectContaining({
        level: "warn",
        msg: "asking for the notion Connection's check failed; a later job asks again",
        connectionType: ConnectionTypes.NOTION,
        err: expect.objectContaining({ message: "queue unavailable" }),
      }),
    ]);
  });
});
