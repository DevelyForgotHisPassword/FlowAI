import { z } from "zod";
export const kinds = [
  "Comment",
  "Incoming DM",
  "Public reply",
  "Send DM",
  "Tracked link",
  "Condition",
  "Add tag",
] as const;
export type Kind = (typeof kinds)[number];
const id = z.string().regex(/^[\w-]{1,64}$/);
export const schema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  nodes: z
    .array(
      z.object({
        id,
        type: z.literal("step"),
        position: z.object({ x: z.number(), y: z.number() }),
        data: z.object({
          kind: z.enum(kinds),
          value: z.string().trim().max(800),
          post: z.string().regex(/^\d{0,40}$/),
        }),
      }),
    )
    .min(1)
    .max(40),
  edges: z
    .array(
      z.object({
        id: z.string().max(180),
        source: id,
        target: id,
        sourceHandle: z.enum(["yes", "no"]).nullish(),
      }),
    )
    .max(80),
});
export type Flow = z.infer<typeof schema>;
export type Input = {
  kind: "Comment" | "Incoming DM";
  text: string;
  post: string;
};
export const trigger = (k: Kind) => k === "Comment" || k === "Incoming DM";
export function validate(raw: unknown) {
  const f = schema.parse(raw),
    map = new Map(f.nodes.map((n) => [n.id, n]));
  const roots = f.nodes.filter((n) => trigger(n.data.kind));
  if (roots.length !== 1 || map.size !== f.nodes.length)
    throw Error("Use exactly one trigger.");
  const seen = new Set<string>();
  function visit(i: string, privateCount = 0, publicCount = 0) {
    const n = map.get(i);
    if (!n || seen.has(i)) throw Error("Remove loops or repeated paths.");
    seen.add(i);
    const { kind, value } = n.data;
    if (!trigger(kind) && !value) throw Error("Complete " + kind);
    if (
      kind === "Tracked link" &&
      (!URL.canParse(value) || new URL(value).protocol !== "https:")
    )
      throw Error("Use an HTTPS link.");
    if (kind === "Public reply" && roots[0].data.kind !== "Comment")
      throw Error("Public replies need a comment.");
    if (kind === "Public reply" && ++publicCount > 1)
      throw Error("Keep one public reply per path.");
    if (
      (kind === "Send DM" || kind === "Tracked link") &&
      ++privateCount > (roots[0].data.kind === "Comment" ? 1 : 4)
    )
      throw Error(
        "Too many private messages. A tracked link counts as a message.",
      );
    const outs = f.edges.filter((e) => e.source === i);
    const ports = outs.map((e) => e.sourceHandle || "yes");
    if (
      new Set(ports).size !== ports.length ||
      (kind !== "Condition" && ports.includes("no"))
    )
      throw Error("Use one connection per output.");
    outs.forEach((e) => visit(e.target, privateCount, publicCount));
  }
  visit(roots[0].id);
  if (seen.size !== map.size || f.edges.length !== map.size - 1)
    throw Error("Connect every step.");
  return f;
}
export function run(f: Flow, event: Input) {
  let n = f.nodes.find((n) => trigger(n.data.kind));
  const matches = (s: string) =>
    s
      .split(",")
      .some(
        (w) =>
          w.trim() && event.text.toLowerCase().includes(w.trim().toLowerCase()),
      );
  if (
    !n ||
    n.data.kind !== event.kind ||
    (event.kind === "Comment" && n.data.post && event.post !== n.data.post) ||
    (n.data.value && !matches(n.data.value))
  )
    return [];
  const steps: Flow["nodes"][number]["data"][] = [];
  while (n && steps.length < f.nodes.length) {
    const { kind, value } = n.data;
    steps.push(n.data);
    const port: string = kind === "Condition" && !matches(value) ? "no" : "yes";
    const edge: Flow["edges"][number] | undefined = f.edges.find(
      (e) => e.source === n!.id && (e.sourceHandle || "yes") === port,
    );
    n = f.nodes.find((x) => x.id === edge?.target);
  }
  return steps;
}
export function starter(
  name = "New automation",
  keyword = "guide",
  dm = false,
): Flow {
  const data: [Kind, string][] = [
    [dm ? "Incoming DM" : "Comment", keyword],
    ...(dm
      ? []
      : [["Public reply", "Thanks! Check your inbox."] as [Kind, string]]),
    ["Send DM", "Hi! Thanks for your interest. How can I help?"],
    ["Add tag", keyword],
  ];
  return {
    id: crypto.randomUUID(),
    name,
    enabled: false,
    nodes: data.map(([kind, value], i) => ({
      id: String(i),
      type: "step",
      data: { kind, value, post: "" },
      position: { x: 100, y: i * 148 },
    })),
    edges: data
      .slice(1)
      .map((_, i) => ({
        id: "e" + i,
        source: String(i),
        target: String(i + 1),
      })),
  };
}
