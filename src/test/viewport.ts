/** Fakes window.matchMedia for `(min-width: Npx)` queries at the given width. Call the returned function to undo it. */
export function stubViewport(width: number): (next?: number) => void {
  const had = Object.prototype.hasOwnProperty.call(window, "matchMedia");
  const before = window.matchMedia;
  let current = width;
  const lists: Array<{ q: string; listeners: Set<(e: MediaQueryListEvent) => void> }> = [];
  const matches = (q: string) => {
    const m = /min-width:\s*(\d+)px/.exec(q);
    return m ? current >= Number(m[1]) : false;
  };
  window.matchMedia = ((q: string) => {
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const mql = {
      media: q,
      get matches() { return matches(q); },
      onchange: null,
      addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.add(l),
      removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
      addListener: (l: (e: MediaQueryListEvent) => void) => listeners.add(l),
      removeListener: (l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
    lists.push({ q, listeners });
    return mql;
  }) as typeof window.matchMedia;
  /** With a width: resize and notify listeners. Without: restore the real matchMedia. */
  return (next?: number) => {
    if (next !== undefined) {
      current = next;
      for (const { q, listeners } of lists) listeners.forEach((l) => l({ matches: matches(q), media: q } as MediaQueryListEvent));
      return;
    }
    if (had) window.matchMedia = before;
    else delete (window as { matchMedia?: unknown }).matchMedia;
  };
}
