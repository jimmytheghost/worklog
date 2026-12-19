import type { FastifyInstance } from "fastify";
import { setupOrigin, type SunoAccount } from "./suno.js";

function page(account: SunoAccount, publisher: boolean, error = false) {
  const connected = account.enabled;
  const share = publisher ? `<label><input type="checkbox" name="share" value="yes" ${account.sharing ? "checked" : ""}>
    Share my balance and monthly credit history on the public Worklog website. Each reading shows song credits left,
    monthly allowance, reset date (estimated when needed) and check time. Only matching accounts combine readings.
    Turning off sharing keeps my history on this computer. Re-enabling sharing restores previously shared readings.</label>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Suno · Worklog</title><style>
    body{background:#0c1117;color:#e2e8ed;font:16px/1.55 system-ui;margin:0}
    main{max-width:28rem;margin:10vh auto;padding:1.5rem}strong{color:#8cead1;letter-spacing:.08em}
    h1{font-size:1.75rem;line-height:1.2;margin:.5em 0}p,label{color:#c6d1dc}
    label{display:block;margin-block:1.4rem}button{border:0;border-radius:.45rem;background:#8cead1;
    font:inherit;font-weight:600;color:#10241f;padding:.65rem 1rem;cursor:pointer;margin:0 .4em .7em 0}
    button[value=disconnect]{color:#eee;background:#303b47} [role=alert]{color:#ffbf9a}
    </style></head><body><main><strong>WORKLOG</strong>
    <h1>${connected ? "Suno is connected" : "Connect Suno"}</h1>
    ${error ? '<p role="alert">Worklog could not complete that request. Check your connection and try again.</p>' : ""}
    <p>${connected ? "Open Worklog to see your credits. " : ""}Worklog checks your credit balance on this computer.
    Sign-in stays in your system credential store. Worklog never requests permission to spend credits.</p>
    <form action="/suno" method="post">${share}
    <button name="action" value="connect">${connected ? "Reconnect" : "Sign in with Suno"}</button>
    ${connected && publisher ? '<button name="action" value="save">Save sharing</button>' : ""}
    ${connected || account.state === "failed" ? '<button name="action" value="disconnect">Disconnect</button>' : ""}
    </form></main></body></html>`;
}

export function registerSuno(app: FastifyInstance, account: SunoAccount, publisher: boolean) {
  app.register(async routes => {
    routes.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 1024 },
      (_request, body, done) => done(null, new URLSearchParams(String(body))));
    routes.addHook("onRequest", async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "same-origin")
        .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
      if ("http://" + request.headers.host !== setupOrigin ||
          (request.method === "POST" && request.headers.origin !== setupOrigin)) {
        return reply.code(403).send();
      }
    });
    routes.get("/suno", async (_request, reply) => reply.type("text/html").send(page(account, publisher)));
    routes.post("/suno", async (request, reply) => {
      if (!(request.body instanceof URLSearchParams)) return reply.code(400).send();
      const action = request.body.get("action");
      const share = publisher && request.body.get("share") === "yes";
      try {
        if (action === "connect") {
          const { state, url } = await account.start(share);
          reply.header("Set-Cookie", `worklog_suno=${state}; HttpOnly; SameSite=Lax; Path=/suno/callback; Max-Age=600`);
          return reply.redirect(url, 303);
        }
        if (action === "disconnect") await account.disconnect();
        else if (action === "save" && publisher) account.setSharing(share);
        else return reply.code(400).send();
        return reply.redirect("/suno", 303);
      } catch { return reply.code(502).type("text/html").send(page(account, publisher, true)); }
    });
    routes.get<{ Querystring: { code?: string; state?: string } }>("/suno/callback", async (request, reply) => {
      const { code, state } = request.query;
      if (!code || typeof code !== "string" || typeof state !== "string" ||
          !request.headers.cookie?.split(/; */).includes("worklog_suno=" + state)) {
        return reply.code(400).type("text/html").send(page(account, publisher, true));
      }
      reply.header("Set-Cookie", "worklog_suno=; HttpOnly; SameSite=Lax; Path=/suno/callback; Max-Age=0");
      try {
        await account.finish(code, state);
        return reply.redirect("/suno", 303);
      } catch { return reply.code(502).type("text/html").send(page(account, publisher, true)); }
    });
  });
}
