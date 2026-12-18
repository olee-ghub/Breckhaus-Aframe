import { createServer } from "node:http";
import { handle } from "./app.js";
import { applySchema, openSqlite } from "./db.js";
import { loadSamplesFromDisk } from "./load-samples.js";
import { logInfo } from "./log.js";
import { seed } from "./seed.js";

const port = Number(process.env.PORT || 8787);
const store = openSqlite(process.env.STR_OPERATOR_DB || ":memory:");
const samples = loadSamplesFromDisk();
await applySchema(store);
await seed(store, samples, process.env);

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const host = req.headers.host || `127.0.0.1:${port}`;
  const request = new Request(`http://${host}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const response = await handle(request, { store, env: process.env });
  const headers = Object.fromEntries(response.headers);
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
});

server.listen(port, "127.0.0.1", () => {
  logInfo(process.env, "listening", { port, app: "str-operator" });
});
