import base from "../../vite.config";

const config = base({ command: "serve", mode: "test" });
config.test = { ...config.test, environment: "node", include: ["scripts/demo/*.demo.ts"], setupFiles: [] };
export default config;
