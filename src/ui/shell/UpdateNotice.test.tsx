import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AvailableUpdate } from "../platform";
import { UpdateNotice } from "./UpdateNotice";

const update = (install: () => Promise<void> = async () => {}): AvailableUpdate => ({ version: "0.2.0", install });

describe("UpdateNotice", () => {
  it("shows nothing when the app is up to date", async () => {
    const check = vi.fn(async () => null);
    const { container } = render(<UpdateNotice check={check} />);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when the check fails (e.g. offline)", async () => {
    const check = vi.fn(async () => {
      throw new Error("offline");
    });
    const { container } = render(<UpdateNotice check={check} />);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("names the new version and installs it on click", async () => {
    const install = vi.fn(async () => {});
    render(<UpdateNotice check={async () => update(install)} />);
    expect(await screen.findByText("Version 0.2.0 is available")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    expect(install).toHaveBeenCalledOnce();
  });

  it("says it's updating while the download runs, and can't be clicked twice", async () => {
    let finish = () => {};
    const install = vi.fn(() => new Promise<void>((r) => (finish = r)));
    render(<UpdateNotice check={async () => update(install)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Update and restart" }));
    const busy = screen.getByRole("button", { name: "Updating…" });
    expect(busy).toBeDisabled();
    finish();
  });

  it("says what went wrong and lets you try again", async () => {
    const install = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(undefined);
    render(<UpdateNotice check={async () => update(install)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Update and restart" }));
    expect(await screen.findByText("The update didn't download. Check your connection and try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("in the icon rail it is one labeled icon button that installs", async () => {
    const install = vi.fn(async () => {});
    render(<UpdateNotice compact check={async () => update(install)} />);
    const button = await screen.findByRole("button", { name: "Update to version 0.2.0 and restart" });
    expect(button).toHaveAttribute("title", "Update to version 0.2.0 and restart");
    expect(screen.queryByText("Version 0.2.0 is available")).toBeNull();
    await userEvent.click(button);
    expect(install).toHaveBeenCalledOnce();
  });
});
