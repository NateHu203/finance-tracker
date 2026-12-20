import { act, renderHook } from "@testing-library/react";
import { stubViewport } from "@/test/viewport";
import { useShell } from "./useShell";

describe("useShell", () => {
  it.each([[1200, "full"], [1000, "full"], [800, "rail"], [720, "rail"], [390, "phone"]] as const)("at %ipx it is %s", (w, shell) => {
    const restore = stubViewport(w);
    expect(renderHook(() => useShell()).result.current).toBe(shell);
    restore();
  });

  it("is full when matchMedia is missing", () => {
    const real = window.matchMedia;
    // Old webviews and some test environments have none.
    (window as { matchMedia?: unknown }).matchMedia = undefined;
    try {
      expect(renderHook(() => useShell()).result.current).toBe("full");
    } finally {
      window.matchMedia = real;
    }
  });

  it("follows the window as it is resized", () => {
    const resize = stubViewport(1200);
    const { result } = renderHook(() => useShell());
    act(() => resize(800));
    expect(result.current).toBe("rail");
    act(() => resize(390));
    expect(result.current).toBe("phone");
    resize();
  });
});
