import { expect, it } from "vitest";
import { placeSteps } from "./utils";

const plain = { label: "Step" };
const branched = { label: "Step", branch: { when: "Refused", steps: [plain] } };

it.each([
  ["to the end", [plain, branched, plain], [1, 2, 1]],
  ["to the next branch", [branched, plain, branched], [2, 1, 1]],
  ["of one column beside a neighbour", [branched, branched], [1, 1]],
])("gives a branch the room %s", (_case, steps, rooms) => {
  const placed = placeSteps(steps);
  expect(placed.map(({ column }) => column)).toEqual(
    steps.map((_step, index) => index + 1),
  );
  expect(placed.map(({ room }) => room)).toEqual(rooms);
});
