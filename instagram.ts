import { z } from "zod";
import {
  type Env,
  type Account,
  type Event,
  type Send,
  day,
  enc,
  equal,
  random,
  sql,
  execute,
  allowed,
  log,
  quota,
} from "./core";
const id = z.string().regex(/^\d{1,40}$/);
const scopes = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
];
const api = "https://graph.instagram.com/";
function graph(e: Env) {
  if (!/^v\d+\.0$/.test(e.GRAPH_VERSION)) throw Error();
  return api + e.GRAPH_VERSION + "/";
}
const callback = (e: Env) => e.APP_URL + "/api/callback";
function ready(e: Env) {
  return !!(
    e.OWNER_HASH &&
    e.IG_APP_ID &&
    e.IG_APP_SECRET &&
    e.WEBHOOK_VERIFY &&
    e.APP_URL?.startsWith("https://") &&
    /^[a-f0-9]{64}$/.test(e.TOKEN_KEY)
  );
}
function bytes(hex: string) {
  if (!/^(?:[a-f0-9]{2})+$/.test(hex)) throw Error();
  return Uint8Array.from(hex.match(/../g)!, (v) => parseInt(v, 16));
}
async function key(e: Env) {
  if (e.TOKEN_KEY.length !== 64) throw Error();
  return crypto.subtle.importKey("raw", bytes(e.TOKEN_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
const aad = (a: Pick<Account, "slot" | "ig">) =>
  enc.encode(a.slot + ":" + a.ig);
export async function seal(
  e: Env,
  a: Pick<Account, "slot" | "ig">,
  token: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(a) },
    await key(e),
    enc.encode(token),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(data)));
}
export async function unseal(e: Env, a: Account) {
  const raw = Uint8Array.from(atob(a.token), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.slice(0, 12), additionalData: aad(a) },
      await key(e),
      raw.slice(12),
    ),
  );
}
async function request(url: string, token?: string, body?: object) {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body && !(body instanceof URLSearchParams)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: body instanceof URLSearchParams ? body : JSON.stringify(body),
  });
  if (!r.ok) throw Error();
  return await r.json();
}
const long = z.object({
  access_token: z.string().min(1),
  expires_in: z
    .number()
    .positive()
    .max(90 * 86400),
});
export async function oauth(e: Env, u: URL, slot: number, session: string) {
  if (!ready(e))
    return new Response("Configure HTTPS and Instagram credentials first.", {
      status: 503,
    });
  const p = u.pathname;
  try {
    if (p === "/api/connect") {
      const state = random();
      await sql(
        e,
        "INSERT INTO oauth VALUES(?,?,?,?)",
        state,
        session,
        slot,
        Date.now() + 600000,
      ).run();
      const params = new URLSearchParams({
        client_id: e.IG_APP_ID,
        redirect_uri: callback(e),
        response_type: "code",
        scope: scopes.join(","),
        state,
        enable_fb_login: "0",
        force_authentication: "1",
      });
      return Response.json({
        url: "https://www.instagram.com/oauth/authorize?" + params,
      });
    }
    if (p === "/api/refresh") {
      const a = await sql(
        e,
        "SELECT * FROM accounts WHERE slot=?",
        slot,
      ).first<Account>();
      if (!a || a.expires <= Date.now() || a.issued + day > Date.now())
        return new Response(
          "Refresh requires a valid token at least 24 hours old.",
          { status: 409 },
        );
      const t = long.parse(
        await request(
          api +
            "refresh_access_token?" +
            new URLSearchParams({
              grant_type: "ig_refresh_token",
              access_token: await unseal(e, a),
            }),
        ),
      );
      const now = Date.now();
      if (
        !(
          await sql(
            e,
            "UPDATE accounts SET token=?,issued=?,expires=? WHERE slot=? AND issued=?",
            await seal(e, a, t.access_token),
            now,
            now + t.expires_in * 1000,
            slot,
            a.issued,
          ).run()
        ).meta.changes
      )
        throw Error();
      return Response.json({});
    }
    const q = u.searchParams;
    const pending = await sql(
      e,
      "DELETE FROM oauth WHERE state=? AND session=? AND expires>? RETURNING slot",
      q.get("state") || "",
      session,
      Date.now(),
    ).first<{ slot: number }>();
    if (!pending || !q.get("code")) throw Error();
    slot = pending.slot;
    const short = z
      .object({
        access_token: z.string().min(1),
        permissions: z.union([z.string(), z.array(z.string())]).optional(),
      })
      .parse(
        await request(
          "https://api.instagram.com/oauth/access_token",
          undefined,
          new URLSearchParams({
            client_id: e.IG_APP_ID,
            client_secret: e.IG_APP_SECRET,
            grant_type: "authorization_code",
            redirect_uri: callback(e),
            code: q.get("code")!,
          }),
        ),
      );
    const perms =
      typeof short.permissions === "string"
        ? short.permissions.split(",").map((s) => s.trim())
        : short.permissions;
    if (!perms || !scopes.every((s) => perms.includes(s))) throw Error();
    const t = long.parse(
      await request(
        api +
          "access_token?" +
          new URLSearchParams({
            grant_type: "ig_exchange_token",
            client_secret: e.IG_APP_SECRET,
            access_token: short.access_token,
          }),
      ),
    );
    const profile = z
      .object({
        user_id: id,
        username: z.string().min(1),
        account_type: z.enum(["BUSINESS", "MEDIA_CREATOR", "CREATOR"]),
      })
      .parse(
        await request(
          graph(e) + "me?fields=user_id,username,account_type",
          t.access_token,
        ),
      );
    const ig = profile.user_id;
    if (
      await sql(
        e,
        "SELECT 1 FROM accounts WHERE (slot=? AND ig<>?) OR (slot<>? AND ig=?)",
        slot,
        ig,
        slot,
        ig,
      ).first()
    )
      throw Error();
    z.object({ success: z.literal(true) }).parse(
      await request(graph(e) + ig + "/subscribed_apps", t.access_token, {
        subscribed_fields: ["comments", "messages"],
      }),
    );
    const now = Date.now();
    if (
      !(
        await sql(
          e,
          "INSERT INTO accounts VALUES(?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET username=excluded.username,token=excluded.token,issued=excluded.issued,expires=excluded.expires WHERE accounts.ig=excluded.ig",
          slot,
          ig,
          profile.username,
          await seal(e, { slot, ig }, t.access_token),
          now,
          now + t.expires_in * 1000,
        ).run()
      ).meta.changes
    )
      throw Error();
    return new Response(null, { status: 303, headers: { Location: "/" } });
  } catch {
    return new Response(
      "Instagram authorization failed. Check permissions, account slot and token validity.",
      { status: 400 },
    );
  }
}
export async function signed(
  secret: string,
  header: string,
  body: ArrayBuffer,
) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(header)) return false;
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", k, bytes(header.slice(7)), body);
}
const envelope = z.object({
  object: z.literal("instagram"),
  entry: z
    .array(
      z.object({
        id,
        changes: z.array(z.unknown()).optional(),
        messaging: z.array(z.unknown()).optional(),
      }),
    )
    .max(20),
});
const comment = z.object({
  field: z.literal("comments"),
  value: z.object({
    id,
    text: z.string(),
    from: z.object({ id }),
    media: z.object({ id }),
  }),
});
const message = z.object({
  sender: z.object({ id }),
  recipient: z.object({ id }),
  timestamp: z.number().int(),
  message: z.object({
    mid: z.string().min(1).max(512),
    text: z.string().min(1),
    is_echo: z.literal(false).optional(),
    is_deleted: z.literal(false).optional(),
    is_unsupported: z.literal(false).optional(),
  }),
});
export const send: Send = async (e, a, x, pub, text) => {
  const token = await unseal(e, a);
  if (!allowed(x) || a.expires <= Date.now()) throw Error();
  if (pub) {
    if (x.kind !== "Comment") throw Error();
    z.object({ id: z.string().min(1) }).parse(
      await request(graph(e) + id.parse(x.id) + "/replies", token, {
        message: text,
      }),
    );
  } else {
    const recipient =
      x.kind === "Comment" ? { comment_id: x.id } : { id: x.person };
    z.object({ message_id: z.string().min(1) }).parse(
      await request(graph(e) + a.ig + "/messages", token, {
        recipient,
        message: { text },
      }),
    );
  }
};
export async function webhook(r: Request, e: Env) {
  const deny = () => new Response("Denied", { status: 403 });
  if (!ready(e) || new URL(r.url).origin !== e.APP_URL) return deny();
  if (r.method === "GET") {
    const q = new URL(r.url).searchParams;
    return q.get("hub.mode") === "subscribe" &&
      equal(q.get("hub.verify_token") || "", e.WEBHOOK_VERIFY) &&
      q.has("hub.challenge")
      ? new Response(q.get("hub.challenge"), {
          headers: { "Content-Type": "text/plain" },
        })
      : deny();
  }
  const body = await r.arrayBuffer();
  if (
    !(await signed(
      e.IG_APP_SECRET,
      r.headers.get("x-hub-signature-256") || "",
      body,
    ))
  )
    return deny();
  const batch = envelope.safeParse(JSON.parse(new TextDecoder().decode(body)));
  if (!batch.success) return deny();
  for (const entry of batch.data.entry) {
    const a = await sql(
      e,
      "SELECT * FROM accounts WHERE ig=?",
      entry.id,
    ).first<Account>();
    if (!a) continue;
    for (const item of [...(entry.messaging || []), ...(entry.changes || [])]) {
      const m = message.safeParse(item).data,
        c = comment.safeParse(item).data?.value;
      let x: Event;
      if (m && m.recipient.id === a.ig)
        x = {
          kind: "Incoming DM",
          text: m.message.text,
          id: m.message.mid,
          person: m.sender.id,
          at: m.timestamp,
          post: "",
        };
      else if (c && c.from.id !== a.ig) {
        if (
          a.expires <= Date.now() ||
          !(await quota(e, "read" + a.slot, 100, 3600000))
        ) {
          await log(e, a.slot, "Errors", "Comment lookup unavailable");
          continue;
        }
        // Delivery time does not prove the age of a comment.
        try {
          const info = z
            .object({ timestamp: z.string() })
            .parse(
              await request(
                graph(e) + c.id + "?fields=timestamp",
                await unseal(e, a),
              ),
            );
          x = {
            kind: "Comment",
            text: c.text,
            id: c.id,
            person: c.from.id,
            post: c.media.id,
            at: Date.parse(info.timestamp),
          };
        } catch {
          await log(e, a.slot, "Errors", "Cannot verify comment time");
          continue;
        }
      } else continue;
      await execute(e, a, x, send);
    }
  }
  return new Response("OK");
}
