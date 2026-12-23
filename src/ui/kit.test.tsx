import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stubViewport } from "@/test/viewport";
import { Modal } from "./kit";

function Page() {
  return (
    <>
      <button>Behind the dialog</button>
      <Modal label="Edit" onClose={() => {}}>
        <input aria-label="Name" />
        <button>Save</button>
      </Modal>
    </>
  );
}

describe("Modal keeps keyboard focus inside", () => {
  let restore: () => void;
  afterEach(() => restore?.());

  it.each([1200, 390])("at %ipx, Tab and Shift+Tab cycle within the dialog", async (width) => {
    restore = stubViewport(width);
    render(<Page />);
    const name = screen.getByRole("textbox", { name: "Name" });
    const save = screen.getByRole("button", { name: "Save" });
    expect(name).toHaveFocus();
    await userEvent.tab();
    expect(save).toHaveFocus();
    await userEvent.tab();
    expect(name).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(save).toHaveFocus();
    expect(screen.getByRole("button", { name: "Behind the dialog", hidden: true })).not.toHaveFocus();
  });
});
