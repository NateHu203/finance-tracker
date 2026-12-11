import { useSearchParams } from "react-router-dom";
import { listAccounts } from "@/db/repo";
import { useQuery } from "../data";

export function Transactions() {
  const [params, setParams] = useSearchParams();
  const accounts = useQuery(listAccounts, []);
  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold">Transactions</h1>
      <select aria-label="Account" value={params.get("account") ?? ""} onChange={(e) => setParams({ account: e.target.value })}>
        <option value="">All accounts</option>
        {accounts?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
  );
}
