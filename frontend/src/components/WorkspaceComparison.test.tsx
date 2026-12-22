import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { WorkspaceComparison } from "./WorkspaceComparison";

it("reveals the selected workflow and restores the split view", () => {
  render(<WorkspaceComparison />);
  const divider = screen.getByRole("slider");
  for (const [name, value] of [
    ["Without UtilityQ", "100"],
    ["With UtilityQ", "0"],
    ["Side by side", "50"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(divider).toHaveValue(value);
  }
});
it("keeps the comparison accessible between presets", () => {
  render(<WorkspaceComparison />);
  const divider = screen.getByRole("slider");
  fireEvent.change(divider, { target: { value: "35" } });
  expect(divider).toHaveAttribute(
    "aria-valuetext",
    "35% without UtilityQ, 65% with UtilityQ"
  );
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
});
