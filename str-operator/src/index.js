import { handle } from "./app.js";
import { applySchema, wrapD1 } from "./db.js";
import { logError } from "./log.js";
import { seed } from "./seed.js";
import { samples } from "./generated/samples.js";

export default {
  async fetch(request, env) {
    try {
      const store = wrapD1(env.DB);
      await applySchema(store);
      await seed(store, samples, env);
      return await handle(request, { store, env });
    } catch (error) {
      logError(env, "request_failed", error);
      return new Response(JSON.stringify({ error: "request_failed" }), {
        status: 500,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }
  },
};
