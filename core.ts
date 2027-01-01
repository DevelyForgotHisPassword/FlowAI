import { run, validate, type Input } from "./engine";
export interface Env {
  DB: D1Database;
  OWNER_HASH: string;
  TOKEN_KEY: string;
  APP_URL: string;
  IG_APP_ID: string;
  IG_APP_SECRET: string;
  WEBHOOK_VERIFY: string;
  GRAPH_VERSION: string;
  LIVE_SEND: string;
}
export type Account = {
  slot: number;
  ig: string;
  username: string;
  token: string;
  issued: number;
  expires: number;
};
export type Event = Input & { id: string; person: string; at: number };
export const enc = new TextEncoder();
export const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
export const hash = async (s: string) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const random = () =>
  hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
export function equal(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export const day = 86400000;
export const sql = (e: Env, q: string, ...params: unknown[]) =>
  e.DB.prepare(q).bind(...params);
export async function quota(e: Env, key: string, max: number, period = 60000) {
  const now = Date.now();
  return !!(await sql(
    e,
    "INSERT INTO limits VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET n=CASE WHEN expires<=? THEN 1 ELSE n+1 END, expires=CASE WHEN expires<=? THEN ? ELSE expires END RETURNING n",
    key,
    now + period,
    now,
    now,
    now + period,
  )
    .first<number>("n")
    .then((n) => n && n <= max));
}
export const log = (e: Env, slot: number, kind: string, detail: string) =>
  sql(
    e,
    "INSERT INTO logs VALUES(?,?,?,?)",
    slot,
    kind,
    detail,
    Date.now(),
  ).run();
export const live = (e: Env) =>
  e.LIVE_SEND === "true" &&
  !!(
    e.OWNER_HASH &&
    e.IG_APP_ID &&
    e.IG_APP_SECRET &&
    e.WEBHOOK_VERIFY &&
    e.TOKEN_KEY &&
    /^https:\/\//.test(e.APP_URL) &&
    /^v\d+\.0$/.test(e.GRAPH_VERSION)
  );
export function allowed(x: Event, now = Date.now()) {
  return (
    Number.isSafeInteger(x.at) &&
    x.at > 0 &&
    now >= x.at &&
    now - x.at < (x.kind === "Comment" ? 7 * day : day) - 60000
  );
}
export type Send = (
  e: Env,
  a: Account,
  x: Event,
  pub: boolean,
  message: string,
) => Promise<void>;
export async function execute(e: Env, a: Account, x: Event, send: Send) {
  const s = a.slot;
  if (!allowed(x) || x.person === a.ig) return;
  const claim = await sql(
    e,
    "INSERT OR IGNORE INTO seen VALUES(?,?)",
    JSON.stringify([a.ig, x.kind, x.id]),
    Date.now(),
  ).run();
  if (!claim.meta.changes) return;
  await sql(
    e,
    "INSERT INTO contacts(slot,person,at) VALUES(?,?,?) ON CONFLICT(slot,person) DO UPDATE SET at=max(at,excluded.at)",
    s,
    x.person,
    x.at,
  ).run();
  const flows = await sql(
    e,
    "SELECT body FROM flows WHERE slot=? ORDER BY at DESC LIMIT 50",
    s,
  ).all<{ body: string }>();
  for (const row of flows.results) {
    const f = validate(JSON.parse(row.body));
    if (!f.enabled) continue;
    const steps = run(f, x);
    if (!steps.length) continue;
    await log(e, s, "Triggers", f.name);
    if (!live(e)) {
      await log(e, s, "Simulation", steps.map((p) => p.kind).join(" → "));
      return;
    }
    try {
      let dm = false,
        pub = false;
      for (const step of steps) {
        const { kind, value } = step;
        if (kind === "Add tag") {
          await sql(
            e,
            "UPDATE contacts SET tags=json_insert(tags,'$[#]',?) WHERE slot=? AND person=? AND NOT EXISTS(SELECT 1 FROM json_each(tags) WHERE value=?)",
            value,
            s,
            x.person,
            value,
          ).run();
          continue;
        }
        if (
          kind !== "Send DM" &&
          kind !== "Public reply" &&
          kind !== "Tracked link"
        )
          continue;
        const reply = kind === "Public reply";
        if (reply ? pub || x.kind !== "Comment" : dm && x.kind === "Comment")
          throw Error();
        if (reply) pub = true;
        else dm = true;
        if (
          !allowed(x) ||
          a.expires <= Date.now() ||
          !(await quota(e, "send" + s, 10)) ||
          !(await quota(e, "hour" + s, 100, 3600000)) ||
          !(await quota(e, "to" + s + ":" + x.person, 4))
        )
          throw Error();
        let text = value;
        if (kind === "Tracked link") {
          const key = random();
          await sql(
            e,
            "INSERT INTO links VALUES(?,?,?,?)",
            key,
            s,
            value,
            Date.now() + 30 * day,
          ).run();
          text = e.APP_URL + "/r/" + key;
        }
        await send(e, a, x, reply, text);
        await log(e, s, reply ? "Public replies" : "DMs sent", f.name);
      }
    } catch {
      await log(e, s, "Errors", "Stopped · " + f.name);
    }
    return;
  }
}
