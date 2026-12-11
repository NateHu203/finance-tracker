/** One bar split by share, in grey tones; the selected part is the brightest. */
export function ShareBar({ parts, selected, label }: { parts: Array<{ id: string; name: string; cents: number }>; selected: string | null; label: string }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.cents), 0) || 1;
  const pct = (c: number) => Math.round((Math.max(0, c) / total) * 100);
  const tone = (i: number, on: boolean) => (on ? "#1B1C1F" : `rgba(27,28,31,${Math.max(0.08, 0.34 - i * 0.05)})`);
  return (
    <div>
      <div role="img" aria-label={label} className="flex h-2.5 gap-px overflow-hidden rounded-full">
        {parts.map((p, i) => (
          <span key={p.id} title={`${p.name} ${pct(p.cents)}%`} className="h-full transition-colors duration-300" style={{ flex: Math.max(0, p.cents), background: tone(i, p.id === selected) }} />
        ))}
      </div>
      <div aria-hidden className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-sheet-muted">
        {parts.map((p, i) => (
          <span key={p.id} className="flex items-center gap-1.5">
            <i className="inline-block size-2" style={{ background: tone(i, p.id === selected) }} />
            {p.name} {pct(p.cents)}%
          </span>
        ))}
      </div>
    </div>
  );
}
