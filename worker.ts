import { webhook, oauth } from "./instagram";
import {
  type Env,
  type Account,
  sql,
  hash,
  random,
  equal,
  quota,
  log,
  live,
  day,
} from "./core";
import { validate } from "./engine";
const json = Response.json.bind(Response);
const fail = (status = 403, msg = "Request denied") =>
  new Response(msg, { status });
async function route(r: Request, e: Env) {
  const u = new URL(r.url),
    p = u.pathname,
    q = u.searchParams,
    post = r.method === "POST";
  if (!post && r.method !== "GET") return fail(405);
  if (post && Number(r.headers.get("content-length") || Infinity) > 256000)
    return fail(413);
  if (p === "/webhook") return webhook(r, e);
  if (!post && /^\/r\/[a-f0-9]{64}$/.test(p)) {
    const link = await sql(
      e,
      "SELECT slot,url FROM links WHERE id=? AND expires>?",
      p.slice(3),
      Date.now(),
    ).first<{ slot: number; url: string }>();
    if (!link || new URL(link.url).protocol !== "https:") return fail(404);
    await log(e, link.slot, "Link clicks", "Tracked link");
    return new Response(null, { status: 302, headers: { Location: link.url } });
  }
  if (!e.OWNER_HASH && p === "/api/state") return json({ demo: true });
  if (!/^[a-f0-9]{64}$/.test(e.OWNER_HASH) || u.origin !== e.APP_URL)
    return fail(503, "Configure owner and app URL.");
  if (
    post &&
    (r.headers.get("origin") !== u.origin ||
      r.headers.get("content-type") !== "application/json")
  )
    return fail();
  const cookie = (value: string, age: number) => ({
    "Set-Cookie":
      "__Host-flow=" +
      value +
      "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
      age,
  });
  if (p === "/api/login" && post) {
    if (
      !(await quota(
        e,
        "login:" + (r.headers.get("cf-connecting-ip") || "local"),
        8,
        900000,
      ))
    )
      return fail(429);
    const { password } = await r.json<{ password: string }>();
    if (
      typeof password !== "string" ||
      !equal(await hash(password), e.OWNER_HASH)
    )
      return fail(401);
    const token = random();
    await sql(
      e,
      "INSERT INTO sessions VALUES(?,?)",
      await hash(token + e.OWNER_HASH),
      Date.now() + 43200000,
    ).run();
    return json({}, { headers: cookie(token, 43200) });
  }
  const token = r.headers
    .get("cookie")
    ?.match(/(?:^|; *)__Host-flow=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return fail(401);
  const session = await hash(token + e.OWNER_HASH);
  if (
    !(await sql(
      e,
      "SELECT 1 FROM sessions WHERE id=? AND expires>?",
      session,
      Date.now(),
    ).first())
  )
    return fail(401);
  if (post && p === "/api/logout") {
    await sql(e, "DELETE FROM sessions WHERE id=?", session).run();
    return json({}, { headers: cookie("", 0) });
  }
  const s = q.get("slot") === "1" ? 1 : 0;
  if (
    (post && ["/api/connect", "/api/refresh"].includes(p)) ||
    (!post && p === "/api/callback")
  )
    return oauth(e, u, s, session);
  if (post && p === "/api/save") {
    try {
      const flow = validate(await r.json());
      if (
        !(await sql(
          e,
          "INSERT INTO flows SELECT ?,?,?,? WHERE (SELECT count(*) FROM flows WHERE slot=? AND id<>?)<50 ON CONFLICT(slot,id) DO UPDATE SET body=excluded.body,at=excluded.at RETURNING id",
          s,
          flow.id,
          JSON.stringify(flow),
          Date.now(),
          s,
          flow.id,
        ).first())
      )
        return fail(409, "Maximum 50 automations");
      return json({});
    } catch {
      return fail(400, "Cannot save this flow.");
    }
  }
  const people =
      "SELECT person,tags,at FROM contacts WHERE slot=? ORDER BY at DESC",
    logs = "SELECT kind,detail,at FROM logs WHERE slot=? ORDER BY at DESC";
  if (!post && p === "/api/state") {
    const [accounts, flows, contacts, activity, stats] = await e.DB.batch<
      Record<string, unknown>
    >([
      sql(e, "SELECT slot,username,expires FROM accounts"),
      sql(e, "SELECT body FROM flows WHERE slot=? ORDER BY at DESC", s),
      sql(e, people + " LIMIT 100", s),
      sql(e, logs + " LIMIT 100", s),
      sql(
        e,
        "SELECT date(at/1000,'unixepoch') day,kind,count(*) n FROM logs WHERE slot=? AND at>? GROUP BY day,kind",
        s,
        Date.now() - 60 * day,
      ),
    ]);
    const list = accounts.results as Partial<Account>[];
    return json({
      accounts: [0, 1].map((i) => {
        const a = list.find((a) => a.slot === i);
        return a ? "@" + a.username : "";
      }),
      expires: list.find((a) => a.slot === s)?.expires || 0,
      live: live(e),
      flows: flows.results.map((r) => JSON.parse(String(r.body))),
      contacts: contacts.results.map((r) => ({
        ...r,
        tags: JSON.parse(String(r.tags)).join(", "),
      })),
      logs: activity.results,
      stats: stats.results,
    });
  }
  if (!post && p === "/api/export") {
    const c = q.get("table") === "contacts",
      fields = c ? ["person", "tags", "at"] : ["kind", "detail", "at"];
    const rows = (await sql(e, c ? people : logs, s).all()).results;
    const cell = (v: string) =>
      '"' + (/^[\s=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"';
    return new Response(
      [
        fields.join(","),
        ...rows.map((r) => fields.map((k) => cell(String(r[k]))).join(",")),
      ].join("\r\n"),
      {
        headers: {
          "Content-Type": "text/csv;charset=utf-8",
          "Content-Disposition": "attachment; filename=flowdm.csv",
        },
      },
    );
  }
  return fail(404);
}
export default {
  async scheduled(_event: ScheduledController, e: Env) {
    const now = Date.now();
    await e.DB.batch([
      ...["sessions", "oauth", "limits", "links"].map((table) =>
        sql(e, "DELETE FROM " + table + " WHERE expires<=?", now),
      ),
      sql(e, "DELETE FROM seen WHERE at<?", now - 8 * day),
      sql(e, "DELETE FROM logs WHERE at<?", now - 90 * day),
    ]);
  },
  async fetch(r: Request, e: Env) {
    let response: Response;
    try {
      response = await route(r, e);
    } catch {
      response = fail(500, "Request failed safely");
    }
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  },
};
