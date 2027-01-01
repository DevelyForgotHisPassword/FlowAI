import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  LayoutDashboard,
  Workflow,
  Users,
  Activity,
  Settings,
  Send,
  Plus,
  ChevronRight,
  ChevronsUpDown,
  LogOut,
  Zap,
  MousePointerClick,
  TriangleAlert,
  MessageCircle,
  Copy,
  CalendarDays,
  ArrowUpRight,
  Download,
  FlaskConical,
  Camera,
  Menu,
} from "lucide-react";
import { starter, type Flow } from "./engine";
const Editor = lazy(() => import("./Editor"));
import "./style.css";
const nav = ["Dashboard", "Automations", "Contacts", "Activity", "Settings"],
  icons = [LayoutDashboard, Workflow, Users, Activity, Settings];
const metrics = ["Triggers", "DMs sent", "Link clicks", "Errors"],
  colors = ["#087aff", "#8654ed", "#009d81", "#e97624"];
const day = 86400000;
const date = (i: number) =>
  new Date(Date.now() - i * day).toISOString().slice(0, 10);
type Data = {
  demo?: boolean;
  accounts: string[];
  expires: number;
  live: boolean;
  flows: Flow[];
  stats: { day: string; kind: string; n: number }[];
  contacts: { person: string; tags: string; at: number }[];
  logs: { kind: string; detail: string; at: number }[];
};
function sample(slot: number): Data {
  const flows = [
    starter("Guide delivery", "guide"),
    starter("Pricing inquiry", "price", true),
    starter("Reel engagement", "info"),
    starter("Welcome message", "hello", true),
  ];
  flows[0].nodes[2].data = {
    kind: "Tracked link",
    post: "",
    value: "https://example.com/guide",
  };
  flows.forEach((f, i) => (f.enabled = i !== 2));
  const stats = Array.from({ length: 60 }, (_, i) =>
    metrics.map((kind, k) => ({
      day: date(i),
      kind,
      n: Math.round(
        (i < 7
          ? [
              [228, 159, 214, 136, 193, 124, 152],
              [168, 106, 141, 86, 132, 72, 96],
              [42, 54, 38, 23, 67, 50, 65],
              [0, 1, 0, 1, 0, 0, 0],
            ][k][i]
          : [166, 116, 38, 1][k] +
            [46, 36, 14, 1][k] * Math.sin(i * 2.6 + k * 0.4) +
            Math.cos(i * 5 + k) * [31, 30, 10, 1][k]) * (slot ? 0.55 : 1),
      ),
    })),
  ).flat();
  return {
    accounts: ["@studio.luna", "@north.goods"],
    expires: 0,
    live: false,
    flows,
    stats,
    contacts: ["alex", "jules", "maya"].map((person, i) => ({
      person,
      tags: ["guide", "price", "hello"][i],
      at: Date.now() - i * day,
    })),
    logs: metrics.map((kind, i) => ({
      kind,
      detail: [
        "Guide delivery",
        "Pricing inquiry",
        "Guide delivery",
        "Delivery failed",
      ][i],
      at: Date.now() - i * 600000,
    })),
  };
}
const demos = [sample(0), sample(1)];
async function api(path: string, body?: unknown) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (
    import.meta.env.DEV &&
    path.startsWith("state") &&
    !r.headers.get("content-type")?.includes("application/json")
  )
    throw Error("Sign in required");
  if (!r.ok)
    throw Error(
      r.status === 401 ? "Sign in required" : (await r.text()).slice(0, 120),
    );
  return r.json() as Promise<Data & { demo?: boolean; url: string }>;
}
function Charts({ data }: { data: Data }) {
  const [days, setDays] = useState(7),
    [hover, point] = useState(-1);
  const values = metrics.map((kind) =>
    Array.from(
      { length: days * 2 },
      (_, i) =>
        data.stats.find(
          (s) => s.kind === kind && s.day === date(days * 2 - i - 1),
        )?.n || 0,
    ),
  );
  const top = Math.max(
    4,
    Math.ceil(Math.max(...values.flatMap((v) => v.slice(days))) / 4 / 10) * 40,
  );
  const label = (i: number) =>
    new Date(date(days - 1 - i)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <>
      <div className="metrics">
        {metrics.map((m, k) => {
          const Icon = [Zap, Send, MousePointerClick, TriangleAlert][k];
          const sum = (a: number[]) => a.reduce((x, y) => x + y, 0),
            n = sum(values[k].slice(days)),
            prev = sum(values[k].slice(0, days)),
            diff = prev ? Math.round((n / prev - 1) * 100) : 0;
          return (
            <article key={m}>
              <div className="flex items-center gap-3">
                <i style={{ color: colors[k] }}>
                  <Icon />
                </i>
                {m}
              </div>
              <div className="flex items-center gap-3 mt-4">
                <strong>{n.toLocaleString()}</strong>
                {prev > 0 && (
                  <small
                    title="Change from previous period"
                    className={(k === 3 ? diff > 0 : diff < 0) ? "bad" : "good"}
                  >
                    {diff > 0 ? "↑ " : diff < 0 ? "↓ " : ""}
                    {Math.abs(diff)}%
                  </small>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <article className="chart">
        <header>
          <h2>Performance</h2>
          <label className="range">
            <CalendarDays />
            <select
              aria-label="Date range"
              value={days}
              onChange={(e) => {
                setDays(+e.target.value);
                point(-1);
              }}
            >
              {[7, 14, 30].map((d) => (
                <option key={d} value={d}>
                  Last {d} days
                </option>
              ))}
            </select>
          </label>
        </header>
        <div className="legend">
          {metrics.slice(0, 2).map((m, k) => (
            <span key={m}>
              <em style={{ background: colors[k] }} />
              {m}
            </span>
          ))}
        </div>
        <div
          className="plot"
          onPointerLeave={() => point(-1)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            point(Math.round(((e.clientX - r.left) / r.width) * (days - 1)));
          }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} style={{ top: i * 25 + "%" }}>
              <span>{(top * (4 - i)) / 4}</span>
            </div>
          ))}
          <svg viewBox="0 0 900 200" preserveAspectRatio="none">
            {values.slice(0, 2).map((series, k) => {
              const v = series.slice(days),
                dx = 900 / (days - 1),
                y = (i: number) => 200 - (v[i] * 200) / top;
              let d = "M0 " + y(0);
              for (let i = 1; i < days; i++) {
                const x = (i - 0.5) * dx;
                d +=
                  " C" +
                  x +
                  " " +
                  y(i - 1) +
                  " " +
                  x +
                  " " +
                  y(i) +
                  " " +
                  dx * i +
                  " " +
                  y(i);
              }
              return (
                <g key={k}>
                  <defs>
                    <linearGradient id={"g" + k} x2="0" y2="1">
                      <stop stopColor={colors[k]} stopOpacity=".16" />
                      <stop offset="1" stopColor={colors[k]} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path fill={"url(#g" + k + ")"} d={d + " L900 200H0Z"} />
                  <path
                    d={d}
                    stroke={colors[k]}
                    strokeWidth="2.6"
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                  />
                </g>
              );
            })}
          </svg>
          {hover >= 0 && (
            <article
              style={{
                left:
                  Math.min(83, Math.max(17, (hover / (days - 1)) * 100)) + "%",
              }}
            >
              {label(hover)}
              <br />
              {values[0][days + hover]} triggers
              <br />
              {values[1][days + hover]} DMs
            </article>
          )}
        </div>
        <footer>
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{label(Math.round((i * (days - 1)) / 6))}</span>
          ))}
        </footer>
      </article>
    </>
  );
}
function Logo() {
  return (
    <div className="logo">
      <i>
        <Send fill="white" />
      </i>
      FlowDM
    </div>
  );
}
function App() {
  const [busy, saving] = useState(false);
  const [data, load] = useState<Data>(),
    [demo, preview] = useState(false),
    [page, go] = useState(0),
    [slot, switchTo] = useState(0),
    [flow, open] = useState<Flow>(),
    [err, error] = useState(""),
    [menu, toggle] = useState(false);
  const [loading, setLoading] = useState(true);
  const ticket = useRef(0);
  async function refresh(s = slot, local = demo) {
    const request = ++ticket.current;
    error("");
    try {
      const d = local ? demos[s] : await api("state?slot=" + s);
      if (request !== ticket.current) return;
      if (d.demo) {
        preview(true);
        load(demos[s]);
      } else load(d);
      switchTo(s);
    } catch (e) {
      if (request === ticket.current) {
        load(undefined);
        error(String(e));
      }
    }
  }
  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, []);
  if (loading)
    return (
      <section>
        <Logo />
      </section>
    );
  if (!data)
    return (
      <section>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("login", {
                password: new FormData(e.currentTarget).get("password"),
              });
              await refresh();
            } catch {
              error("Check your password or try again later.");
            }
          }}
        >
          <Logo />
          <h1>Owner sign in</h1>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Password"
            required
          />
          <button className="primary">Sign in</button>
          <p>{err === "Error: Sign in required" ? "" : err}</p>
          <button
            type="button"
            onClick={() => {
              preview(true);
              refresh(0, true);
            }}
          >
            Explore demo
          </button>
        </form>
      </section>
    );
  const d = data;
  async function save(f: Flow) {
    if (busy) return;
    saving(true);
    try {
      if (demo) {
        demos[slot] = {
          ...d,
          flows: [f, ...d.flows.filter((x) => x.id !== f.id)],
        };
      } else await api("save?slot=" + slot, f);
      await refresh();
      open(undefined);
    } finally {
      saving(false);
    }
  }
  if (flow)
    return (
      <Suspense fallback={<section>Opening editor…</section>}>
        <Editor initial={flow} back={() => open(undefined)} save={save} />
      </Suspense>
    );
  const rows = page === 2 ? d.contacts : d.logs;
  return (
    <div className="shell">
      {menu && (
        <button
          className="scrim"
          aria-label="Close menu"
          onClick={() => toggle(false)}
        />
      )}
      <nav className={menu ? "show" : ""}>
        <Logo />
        <label className="account">
          <i>
            <Camera />
          </i>
          <select
            disabled={busy}
            aria-label="Instagram account"
            value={slot}
            onChange={(e) => {
              refresh(+e.target.value);
              toggle(false);
            }}
          >
            {d.accounts.map((a, i) => (
              <option key={i} value={i}>
                {a || "Account " + (i + 1)}
              </option>
            ))}
          </select>
          <ChevronsUpDown />
        </label>
        {nav.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={name}
              className={page === i ? "active" : ""}
              onClick={() => {
                go(i);
                toggle(false);
                error("");
                if (!demo) refresh();
              }}
            >
              <Icon />
              {name}
            </button>
          );
        })}
        <div className="grow" />
        <button
          onClick={() => {
            go(4);
            toggle(false);
          }}
        >
          <FlaskConical />
          {demo
            ? "Demo workspace"
            : d.live
              ? "Live sending"
              : "Simulation mode"}
        </button>
        <button
          onClick={async () => {
            if (!demo) await api("logout", {});
            ticket.current++;
            preview(false);
            load(undefined);
            go(0);
            switchTo(0);
            error("");
          }}
        >
          <LogOut />
          {demo ? "Exit demo" : "Sign out"}
        </button>
      </nav>
      <main>
        <header>
          <button
            className="mobile"
            aria-label="Menu"
            onClick={() => toggle(!menu)}
          >
            <Menu />
          </button>
          <h1>{nav[page]}</h1>
          {page < 2 && (
            <button className="primary" onClick={() => open(starter())}>
              <Plus />
              New automation
            </button>
          )}
          {(page === 2 || page === 3) && (
            <button
              onClick={() => {
                if (!demo) {
                  location.href =
                    "/api/export?slot=" +
                    slot +
                    "&table=" +
                    (page === 2 ? "contacts" : "logs");
                  return;
                }
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([
                    [
                      Object.keys(rows[0]),
                      ...rows.map((r) => Object.values(r)),
                    ].join("\n"),
                  ]),
                );
                a.download = nav[page] + ".csv";
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              <Download />
              CSV
            </button>
          )}
        </header>
        {err && <p role="alert">{err}</p>}
        {page === 0 && <Charts data={d} />}
        {page < 2 ? (
          <article className="list">
            <header>
              <h2>{page ? "All automations" : "Recent automations"}</h2>
              {!page && (
                <button onClick={() => go(1)}>
                  View all <ChevronRight />
                </button>
              )}
            </header>
            {!d.flows.length && (
              <p>Create your first automation to test a conversation.</p>
            )}
            {d.flows.slice(0, page ? undefined : 3).map((f) => {
              const t = f.nodes.find((n) =>
                  ["Incoming DM", "Comment"].includes(n.data.kind),
                )!.data,
                comment = t.kind === "Comment";
              return (
                <div className="row" key={f.id}>
                  <button className="grow min-w-0" onClick={() => open(f)}>
                    <i className={comment ? "" : "purple"}>
                      {comment ? <MessageCircle /> : <Send />}
                    </i>
                    <div className="truncate text-left">
                      {f.name}
                      <p>
                        {comment ? "Post or reel comment" : "Incoming DM"} ·{" "}
                        {t.value || "Any text"}
                      </p>
                    </div>
                  </button>
                  <button
                    disabled={busy}
                    title="Toggle automation"
                    onClick={() =>
                      save({ ...f, enabled: !f.enabled }).catch((e) =>
                        error(String(e)),
                      )
                    }
                  >
                    <small className={f.enabled ? "good" : ""}>
                      ● {f.enabled ? "Enabled" : "Disabled"}
                    </small>
                  </button>
                  {page === 1 && (
                    <button
                      title="Duplicate"
                      onClick={() =>
                        open({
                          ...f,
                          id: crypto.randomUUID(),
                          enabled: false,
                          name: f.name + " copy",
                        })
                      }
                    >
                      <Copy />
                    </button>
                  )}
                  <button title="Edit" onClick={() => open(f)}>
                    <ChevronRight />
                  </button>
                </div>
              );
            })}
          </article>
        ) : page === 4 ? (
          <article className="settings">
            <h2>Instagram · {d.accounts[slot] || "Account " + (slot + 1)}</h2>
            <p>
              {demo
                ? "Sample data and temporary edits only. Exit demo to sign in."
                : d.expires > Date.now()
                  ? "Connected until " + new Date(d.expires).toLocaleString()
                  : d.expires
                    ? "Expired"
                    : "Disconnected"}
            </p>
            <p>{d.live ? "Live sending enabled" : "Live sending off"}</p>
            {!demo && (
              <div className="flex flex-wrap gap-2">
                {["Connect", "Refresh token"].map((v, i) => (
                  <button
                    key={v}
                    disabled={!!i && !d.expires}
                    onClick={async () => {
                      try {
                        const r = await api(
                          (i ? "refresh" : "connect") + "?slot=" + slot,
                          {},
                        );
                        if (i) refresh();
                        else location.assign(r.url);
                      } catch (e) {
                        error(String(e));
                      }
                    }}
                  >
                    {v}
                    <ArrowUpRight />
                  </button>
                ))}
              </div>
            )}
          </article>
        ) : (
          <article>
            {!rows.length && <p>No records yet.</p>}
            {rows.map((r, i) => (
              <div key={i} className="row justify-between">
                <b>{"person" in r ? r.person : r.kind}</b>
                {"tags" in r ? r.tags : r.detail}
                <p>{new Date(r.at).toLocaleString()}</p>
              </div>
            ))}
          </article>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
