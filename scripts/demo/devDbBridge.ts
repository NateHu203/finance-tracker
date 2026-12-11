import type { Plugin } from "vite";

/**
 * Development only (`vite` serve, never in builds): lets the app run in a plain
 * browser tab against the demo database, for previews. Listens on localhost only.
 */
export function devDbBridge(file = process.env.FINANCE_DEMO_DB ?? ".superpowers/demo.db"): Plugin {
  return {
    name: "dev-db-bridge",
    apply: "serve",
    async configureServer(server) {
      const { default: Database } = await import("better-sqlite3");
      const db = new Database(file);
      db.pragma("foreign_keys = ON");
      const norm = (ps: unknown[]) => ps.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));
      server.middlewares.use("/__dev_db", (req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          res.setHeader("content-type", "application/json");
          try {
            const { op, sql, params } = JSON.parse(body);
            const stmt = db.prepare(sql);
            let result: unknown;
            if (op === "all") result = stmt.all(...norm(params));
            else {
              const r = stmt.run(...norm(params));
              result = { changes: r.changes, lastId: Number(r.lastInsertRowid) };
            }
            res.end(JSON.stringify({ result }));
          } catch (e) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: String((e as Error).message) }));
          }
        });
      });
    },
  };
}
