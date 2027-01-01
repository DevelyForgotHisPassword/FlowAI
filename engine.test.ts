import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { validate, starter, run } from "./engine";
import { day, execute, quota, allowed, type Env, type Event } from "./core";
export function db() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
  const env = {
    DB: {
      prepare: (q: string) => ({
        bind: (...args: string[]) => {
          const stmt = db.prepare(q);
          return {
            run: async () => ({ meta: stmt.run(...args) }),
            first: async (k?: string) => {
              const r = stmt.get(...args);
              return k ? r?.[k] : r;
            },
            all: async () => ({ results: stmt.all(...args) }),
          };
        },
      }),
    },
    LIVE_SEND: "true",
    OWNER_HASH: "a".repeat(64),
    APP_URL: "https://example.com",
    TOKEN_KEY: "1".repeat(64),
    IG_APP_ID: "1",
    IG_APP_SECRET: "secret",
    WEBHOOK_VERIFY: "verify",
    GRAPH_VERSION: "v25.0",
  } as unknown as Env;
  return { db, env };
}
const x: Event = {
  kind: "Comment",
  id: "23",
  post: "42",
  text: "GUIDE",
  person: "55",
  at: Date.now() - 1000,
};
test("flow validation, branches and media filters", () => {
  const f = starter();
  f.nodes[0].data.post = "42";
  f.nodes[1].data = { kind: "Condition", value: "yes", post: "" };
  assert.equal(run(validate(f), x).length, 2);
  f.edges[1].sourceHandle = "no";
  assert.equal(run(validate(f), x).length, 4);
  assert.equal(run(f, { ...x, post: "43" }).length, 0);
  f.edges[2].target = "0";
  assert.throws(() => validate(f));
});
test("expired, future and missing event times blocked", () => {
  for (const at of [0, NaN, Date.now() + 10000, Date.now() - day * 7])
    assert(!allowed({ ...x, at }));
  assert(!allowed({ ...x, kind: "Incoming DM", at: Date.now() - day }));
});
test("atomic limits, deduplication, tags, dry mode and tracked link", async () => {
  const { db: store, env } = db();
  const f = starter();
  f.enabled = true;
  f.nodes[2].data = {
    kind: "Tracked link",
    post: "",
    value: "https://example.com/info",
  };
  store
    .prepare("INSERT INTO flows VALUES(0,?,?,0)")
    .run(f.id, JSON.stringify(f));
  const a = {
    slot: 0,
    ig: "12",
    token: "",
    username: "",
    issued: 0,
    expires: Date.now() + day,
  };
  const sent: string[] = [];
  const go = (id: string) =>
    execute(env, a, { ...x, id }, async (_, a, x, pub, msg) => {
      sent.push(msg);
    });
  await go("1");
  await go("1");
  assert.equal(sent.length, 2);
  assert.match(sent[1], /^https:\/\/example.com\/r\/[0-9a-f]{64}$/);
  assert.equal(
    store.prepare("SELECT tags FROM contacts").get()?.tags,
    '["guide"]',
  );
  env.LIVE_SEND = "false";
  await go("2");
  assert.equal(sent.length, 2);
  assert(await quota(env, "test", 1));
  assert(!(await quota(env, "test", 1)));
});
import { createHmac } from "node:crypto";
import { oauth, unseal, webhook } from "./instagram";
import worker from "./worker";
test("OAuth state, subscriptions, encrypted credentials, refresh and signed webhooks", async (t) => {
  const { db: store, env } = db();
  const base = env.APP_URL;
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      const p = new URL(url).pathname;
      calls.push(p);
      const response =
        p === "/oauth/access_token"
          ? {
              access_token: "short",
              permissions:
                "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments",
            }
          : p.endsWith("/me")
            ? { user_id: "12", username: "studio", account_type: "BUSINESS" }
            : p.endsWith("/subscribed_apps")
              ? { success: true }
              : p.endsWith("/messages")
                ? { message_id: "1" }
                : p.endsWith("/replies")
                  ? { id: "22" }
                  : p.endsWith("/23")
                    ? { timestamp: new Date(Date.now() - 1000).toISOString() }
                    : { access_token: "long", expires_in: 5184000 };
      return Response.json(response);
    },
  );
  const { url } = (await (
    await oauth(env, new URL(base + "/api/connect"), 0, "s")
  ).json()) as { url: string };
  const callback = new URL(
    base +
      "/api/callback?code=c&state=" +
      new URL(url).searchParams.get("state"),
  );
  assert.equal((await oauth(env, callback, 1, "wrong")).status, 400);
  assert.equal((await oauth(env, callback, 1, "s")).status, 303);
  assert.equal((await oauth(env, callback, 0, "s")).status, 400);
  const a = store
    .prepare("SELECT * FROM accounts")
    .get() as unknown as import("./core").Account;
  assert.equal(a.slot, 0);
  assert.equal(await unseal(env, a), "long");
  await assert.rejects(unseal(env, { ...a, slot: 1 }));
  const refresh = new URL(base + "/api/refresh");
  assert.equal((await oauth(env, refresh, 0, "s")).status, 409);
  store.exec("UPDATE accounts SET issued=0");
  assert.equal((await oauth(env, refresh, 0, "s")).status, 200);
  for (const dm of [true, false]) {
    const f = starter("Test", "guide", dm);
    f.enabled = true;
    store
      .prepare("INSERT INTO flows VALUES(0,?,?,0)")
      .run(f.id, JSON.stringify(f));
  }
  const payload = JSON.stringify({
    object: "instagram",
    entry: [
      {
        id: "12",
        messaging: [
          {
            sender: { id: "55" },
            recipient: { id: "12" },
            timestamp: Date.now() - 2000,
            message: { text: "guide", mid: "mid" },
          },
        ],
        changes: [
          {
            field: "comments",
            value: {
              id: "23",
              from: { id: "55" },
              media: { id: "42" },
              text: "guide",
            },
          },
        ],
      },
    ],
  });
  const hook = (body: string) =>
    webhook(
      new Request(base + "/webhook", {
        method: "POST",
        headers: {
          "x-hub-signature-256":
            "sha256=" +
            createHmac("sha256", env.IG_APP_SECRET)
              .update(payload)
              .digest("hex"),
        },
        body,
      }),
      env,
    );
  assert.equal((await hook(payload + " ")).status, 403);
  assert.equal((await hook(payload)).status, 200);
  assert.equal((await hook(payload)).status, 200);
  assert.equal(calls.filter((p) => p.endsWith("/messages")).length, 2);
  assert.equal(calls.filter((p) => p.endsWith("/replies")).length, 1);
});
test("login origin, wrong passwords, sessions and logout", async () => {
  const { db: store, env } = db();
  const { hash } = await import("./core");
  env.OWNER_HASH = await hash("owner");
  const post = (
    path: string,
    password: string,
    cookie = "",
    origin = env.APP_URL,
  ) => {
    const body = JSON.stringify({ password });
    return worker.fetch(
      new Request(env.APP_URL + "/api/" + path, {
        method: "POST",
        body,
        headers: {
          cookie,
          origin,
          "content-type": "application/json",
          "content-length": String(body.length),
        },
      }),
      env,
    );
  };
  assert.equal(
    (await post("login", "owner", "", "https://other.example")).status,
    403,
  );
  assert.equal((await post("login", "wrong")).status, 401);
  const res = await post("login", "owner");
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await post("logout", "", cookie)).status, 200);
  assert.equal((await post("logout", "", cookie)).status, 401);
});
test("reject multiple private replies, insecure links and foreign slots", async () => {
  const f = starter();
  f.nodes[3].data = {
    kind: "Tracked link",
    value: "http://example.org",
    post: "",
  };
  assert.throws(() => validate(f), /HTTPS/);
  f.nodes[3].data.value = "https://example.org";
  assert.throws(() => validate(f), /Too many/);
  const { env } = db();
  assert.equal(
    (await worker.fetch(new Request(env.APP_URL + "/api/state?slot=1"), env))
      .status,
    401,
  );
  assert.equal(
    (await worker.fetch(new Request(env.APP_URL + "/api/export"), env)).status,
    401,
  );
});
