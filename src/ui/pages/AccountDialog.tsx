import { useState } from "react";
import { X } from "lucide-react";
import type { Account, AccountKind, CardColor, StatementSource } from "@/core/types";
import { AccountError, createAccount, deleteAccount, type AccountInput } from "@/db/repo";
import { updateAccount } from "@/db/repo";
import { CARD_COLORS, CARD_FACES } from "../cardColors";
import { useData } from "../data";
import { field, Modal, primaryButton, quietButton } from "../kit";

export const KIND_LABEL: Record<AccountKind, string> = { checking: "Checking", savings: "Savings", credit_card: "Credit card" };
const SOURCE_LABEL: Record<StatementSource, string> = {
  boa_deposit: "Bank of America (checking & savings)",
  boa_card: "Bank of America card",
  robinhood_card: "Robinhood card",
};
const COLOR_LABEL = (c: CardColor) => c[0].toUpperCase() + c.slice(1);

/**
 * Add or edit one account. `draft` pre-fills a new account (the import step uses it).
 * Type and source are locked once the account has statements; delete is offered only before that.
 */
export function AccountDialog({ account, draft, lockSource = false, hasStatements = false, usedColors = [], onSaved, onClose }: {
  account?: Account;
  draft?: Partial<AccountInput>;
  /** The import step fixes the source to the statement's own. */
  lockSource?: boolean;
  hasStatements?: boolean;
  usedColors?: CardColor[];
  onSaved: (id: number) => void;
  onClose: () => void;
}) {
  const { db, changed } = useData();
  const firstFree = CARD_COLORS.find((c) => !usedColors.includes(c)) ?? CARD_COLORS[0];
  const [a, setA] = useState<AccountInput>(
    account
      ? { name: account.name, kind: account.kind, source: account.source, color: account.color, hidden: account.hidden, last4s: account.last4s }
      : { name: "", kind: "checking", source: "boa_deposit", color: firstFree, hidden: false, last4s: [], ...draft },
  );
  const [digits, setDigits] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof AccountInput>(k: K, v: AccountInput[K]) => setA((x) => ({ ...x, [k]: v }));
  const locked = !!account && hasStatements;

  const attempt = async (job: () => Promise<number>) => {
    try {
      const id = await job();
      changed();
      onSaved(id);
    } catch (e) {
      if (e instanceof AccountError) setError(e.message);
      else throw e;
    }
  };
  const save = () => {
    // A number typed but not yet added still counts.
    const last4s = digits.trim() ? [...a.last4s, digits.trim()] : a.last4s;
    const input = { ...a, last4s };
    return attempt(async () => (account ? (await updateAccount(db, account.id, input), account.id) : createAccount(db, input)));
  };
  const addDigits = () => {
    if (!digits.trim()) return;
    set("last4s", [...a.last4s, digits.trim()]);
    setDigits("");
  };

  const title = account ? `Edit ${account.name}` : "Add account";
  return (
    <Modal label={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-bold text-sheet-hi">{title}</h2>
          <div aria-hidden className="h-[38px] w-[60px] shrink-0 rounded-[5px] shadow-[inset_0_0_0_.5px_rgba(0,0,0,.2)]" style={{ background: CARD_FACES[a.color].bg }} />
        </div>

        <label className="mt-4 block text-[11.5px] font-medium text-sheet-muted">
          Name
          <input autoFocus value={a.name} onChange={(e) => set("name", e.target.value)} className={`${field} mt-1 w-full`} />
        </label>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <label className="block text-[11.5px] font-medium text-sheet-muted">
            Type
            <select disabled={locked} value={a.kind} onChange={(e) => set("kind", e.target.value as AccountKind)} className={`${field} mt-1 w-full disabled:text-sheet-faint`}>
              {(Object.keys(KIND_LABEL) as AccountKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="block text-[11.5px] font-medium text-sheet-muted">
            Last 4 digits
            <input
              inputMode="numeric"
              maxLength={4}
              value={digits}
              onChange={(e) => setDigits(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addDigits();
                }
              }}
              placeholder="e.g. 4821"
              className={`${field} mt-1 w-full`}
            />
          </label>
        </div>
        {a.last4s.length > 0 && (
          <ul aria-label="Last 4 digits on file" className="mt-2 flex flex-wrap gap-1.5">
            {a.last4s.map((n) => (
              <li key={n} className="num inline-flex items-center gap-1 rounded-full bg-panel py-0.5 pr-1 pl-2 text-xs shadow-[inset_0_0_0_1px_var(--line)]">
                ••{n}
                <button type="button" aria-label={`Remove ••${n}`} onClick={() => set("last4s", a.last4s.filter((x) => x !== n))} className="grid size-4 place-items-center rounded-full text-sheet-faint hover:bg-black/[.06] hover:text-sheet-ink">
                  <X size={10} strokeWidth={2.25} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <label className="mt-3 block text-[11.5px] font-medium text-sheet-muted">
          Statements from
          <select disabled={locked || lockSource} value={a.source} onChange={(e) => set("source", e.target.value as StatementSource)} className={`${field} mt-1 w-full disabled:text-sheet-faint`}>
            {(Object.keys(SOURCE_LABEL) as StatementSource[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>
        </label>
        {locked && <p className="mt-1.5 text-xs text-sheet-faint">Type and source are locked because this account has statements.</p>}

        <fieldset className="mt-3">
          <legend className="text-[11.5px] font-medium text-sheet-muted">Card color</legend>
          <div role="radiogroup" aria-label="Card color" className="mt-1.5 flex gap-2">
            {CARD_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={a.color === c}
                aria-label={COLOR_LABEL(c)}
                onClick={() => set("color", c)}
                className={`h-[18px] w-[26px] rounded-[4px] shadow-[inset_0_0_0_.5px_rgba(0,0,0,.2)] ${a.color === c ? "outline-2 outline-offset-2 outline-[#3B5BDB]" : ""}`}
                style={{ background: CARD_FACES[c].bg }}
              />
            ))}
          </div>
        </fieldset>

        <label className="mt-3.5 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={a.hidden} onChange={(e) => set("hidden", e.target.checked)} className="size-[15px] accent-[#3B5BDB]" />
          Hide from sidebar
        </label>

        {error && <p role="alert" className="mt-3 text-[12.5px] text-[#D64541]">{error}</p>}

        {confirmDelete && account ? (
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-sheet-ink">Delete {account.name}? This can't be undone.</p>
            <span className="flex shrink-0 gap-2">
              <button type="button" onClick={() => setConfirmDelete(false)} className={quietButton}>Keep</button>
              <button type="button" onClick={() => attempt(async () => (await deleteAccount(db, account.id), account.id))} className={`${primaryButton} !bg-[#D64541]`}>Delete</button>
            </span>
          </div>
        ) : (
          <div className="mt-5 flex items-center justify-between">
            {account && !hasStatements ? (
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-[12.5px] font-medium text-[#D64541] hover:underline">Delete account</button>
            ) : <span />}
            <span className="flex gap-2">
              <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
              <button type="submit" className={primaryButton}>Save</button>
            </span>
          </div>
        )}
      </form>
    </Modal>
  );
}
