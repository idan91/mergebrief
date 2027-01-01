// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RevisionRange } from ".";

it("gives the exact distance when individual steps no longer fit", () => {
  const { rerender } = render(
    <RevisionRange compare="last-review" baseline={2} head={9} />,
  );
  expect(screen.getByText("+7")).toBeTruthy();

  rerender(<RevisionRange compare="last-review" baseline="abc1234" head={9} />);
  expect(screen.getByText("abc1234")).toBeTruthy();
  expect(screen.queryByText(/^\+\d+$/)).toBeNull();
});
