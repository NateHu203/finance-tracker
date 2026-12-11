import { Car, CircleDashed, Repeat, Shapes, ShoppingBag, ShoppingBasket, Tag, UtensilsCrossed, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  Dining: UtensilsCrossed,
  Shopping: ShoppingBag,
  Transport: Car,
  Household: ShoppingBasket,
  Other: Shapes,
  Subscriptions: Repeat,
};

export const UNCATEGORIZED = "Uncategorized";

/** A category shown as its icon alone, in a square tile; the name is for hover and screen readers. */
export function CategoryIcon({ name, size = 28, decorative = false }: { name: string | null; size?: number; decorative?: boolean }) {
  const label = name ?? UNCATEGORIZED;
  const Icon = name ? ICONS[name] ?? Tag : CircleDashed;
  return (
    <span
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label, title: label })}
      className="grid shrink-0 place-items-center rounded-md bg-[#F1F0EE] text-sheet-muted shadow-[inset_0_0_0_.5px_rgba(0,0,0,.06)]"
      style={{ width: size, height: size }}
    >
      <Icon size={Math.round(size * 0.54)} strokeWidth={1.75} aria-hidden />
    </span>
  );
}
