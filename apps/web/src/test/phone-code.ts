import { screen } from "@testing-library/react";

export function getPhoneCodeSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: "Show all code" });
}
