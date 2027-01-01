import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useState, useRef } from "react";
import {
  ArrowLeft,
  Undo2,
  Play,
  Trash2,
  MessageCircle,
  Send,
  Link2,
  GitBranch,
  Tag,
  Reply,
  X,
} from "lucide-react";
import {
  type Flow,
  type Input,
  type Kind,
  kinds,
  run,
  validate,
  trigger,
} from "./engine";
type Step = Node<Flow["nodes"][number]["data"], "step">;
const types = {
  step: ({ data: { kind, value } }: { data: Step["data"] }) => {
    const Icon = [MessageCircle, Send, Reply, Send, Link2, GitBranch, Tag][
      kinds.indexOf(kind)
    ];
    return (
      <div className="step">
        {!trigger(kind) && <Handle type="target" position={Position.Top} />}
        <div className="flex items-center gap-2">
          <i>
            <Icon />
          </i>
          <b>{kind}</b>
        </div>
        <p className="truncate">{value || "Any text"}</p>
        <Handle
          type="source"
          id="yes"
          style={{ left: kind === "Condition" ? "25%" : "50%" }}
          position={Position.Bottom}
        />
        {kind === "Condition" && (
          <>
            <small>Yes　　　　 No</small>
            <Handle
              type="source"
              id="no"
              style={{ left: "75%" }}
              position={Position.Bottom}
            />
          </>
        )}
      </div>
    );
  },
};
export default function Editor({
  initial,
  back,
  save,
}: {
  initial: Flow;
  back: () => void;
  save: (f: Flow) => Promise<void>;
}) {
  const [f, set] = useState(initial),
    [sel, select] = useState(
      initial.nodes.find((n) => trigger(n.data.kind))?.id || "0",
    ),
    [sim, test] = useState(false),
    [msg, say] = useState(""),
    [event, input] = useState<Input>({
      kind:
        initial.nodes[0].data.kind === "Comment" ? "Comment" : "Incoming DM",
      text: initial.nodes[0].data.value.split(",")[0],
      post: initial.nodes[0].data.post,
    });
  const history = useRef<Flow[]>([]),
    drag = useRef<Flow | null>(null);
  function remember(old = f) {
    history.current = [...history.current.slice(-49), old];
    say("");
  }
  function change(p: Partial<Flow>) {
    remember();
    set({ ...f, ...p });
  }
  const n = f.nodes.find((x) => x.id === sel);
  function edit(p: Partial<Step["data"]>) {
    change({
      nodes: f.nodes.map((x) =>
        x === n ? { ...x, data: { ...x.data, ...p } } : x,
      ),
    });
  }
  function add(kind: Kind) {
    const id = crypto.randomUUID(),
      base = n || f.nodes.at(-1)!,
      free = !f.edges.some((e) => e.source === base.id);
    change({
      nodes: [
        ...f.nodes,
        {
          id,
          type: "step",
          position: {
            x: base.position.x + (free ? 0 : 280),
            y: base.position.y + 148,
          },
          data: { kind, value: "", post: "" },
        },
      ],
      edges: free ? [...f.edges, { id, source: base.id, target: id }] : f.edges,
    });
    select(id);
    test(false);
  }
  function validationMessage(e: unknown) {
    return e instanceof Error && e.name !== "ZodError"
      ? e.message
      : "Check the name, media ID, message length and connections.";
  }
  let trace: string[] = [];
  if (sim)
    try {
      trace = run(validate(f), event).map(
        (s) => s.kind + " · " + (s.value || "Any text"),
      );
    } catch (e) {
      trace = [validationMessage(e)];
    }
  return (
    <div className="editor">
      <header>
        <button
          aria-label="Back"
          onClick={() => {
            if (
              JSON.stringify(f) === JSON.stringify(initial) ||
              confirm("Discard unsaved changes?")
            )
              back();
          }}
        >
          <ArrowLeft />
        </button>
        <input
          aria-label="Flow name"
          className="grow min-w-24"
          value={f.name}
          onChange={(e) => change({ name: e.target.value })}
        />
        <button
          title="Undo"
          onClick={() => {
            set(history.current.pop() || f);
            say("");
          }}
        >
          <Undo2 />
        </button>
        <button onClick={() => change({ enabled: !f.enabled })}>
          {f.enabled ? "Enabled" : "Disabled"}
        </button>
        <button onClick={() => test(!sim)}>
          <Play />
          Simulate
        </button>
        <button
          className="primary"
          onClick={async () => {
            try {
              await save(validate(f));
            } catch (e) {
              say(validationMessage(e));
            }
          }}
        >
          Save
        </button>
      </header>
      {msg && <p role="alert">{msg}</p>}
      <div className="flex flex-1 min-h-0 relative">
        <ReactFlow<Step, Edge>
          nodes={f.nodes.map((n) => ({
            ...n,
            deletable: !trigger(n.data.kind),
            className: n.id === sel ? "current" : "",
          }))}
          edges={f.edges}
          nodeTypes={types}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
          onNodeClick={(_, node) => {
            select(node.id);
            test(false);
            say("");
          }}
          onNodeDragStart={() => {
            drag.current = f;
          }}
          onNodeDragStop={() => {
            if (drag.current) remember(drag.current);
            drag.current = null;
          }}
          onNodesChange={(cs) => {
            if (cs.some((c) => c.type === "remove")) remember();
            set((old) => ({
              ...old,
              nodes: applyNodeChanges<Step>(cs, old.nodes) as Flow["nodes"],
            }));
          }}
          onEdgesChange={(cs) => {
            if (cs.some((c) => c.type === "remove")) remember();
            set((old) => ({
              ...old,
              edges: applyEdgeChanges(cs, old.edges) as Flow["edges"],
            }));
          }}
          onConnect={(c) =>
            change({ edges: addEdge(c, f.edges) as Flow["edges"] })
          }
          deleteKeyCode={["Backspace", "Delete"]}
        >
          <Background />
          <Controls />
        </ReactFlow>
        <aside>
          {sim ? (
            <>
              <header>
                <h2>Simulator</h2>
                <button
                  aria-label="Close simulation"
                  onClick={() => test(false)}
                >
                  <X />
                </button>
              </header>
              <select
                value={event.kind}
                onChange={(e) =>
                  input({ ...event, kind: e.target.value as Input["kind"] })
                }
              >
                <option>Comment</option>
                <option>Incoming DM</option>
              </select>
              <input
                placeholder="Mock text"
                value={event.text}
                onChange={(e) => input({ ...event, text: e.target.value })}
              />
              {event.kind === "Comment" && (
                <input
                  placeholder="Media ID"
                  value={event.post}
                  onChange={(e) => input({ ...event, post: e.target.value })}
                />
              )}
              <p>Preview only · Nothing sent</p>
              {trace.length
                ? trace.map((s, i) => <article key={i}>{s}</article>)
                : "No match"}
            </>
          ) : (
            <>
              <h2>Step settings</h2>
              {n && (
                <>
                  <select
                    value={n.data.kind}
                    onChange={(e) => edit({ kind: e.target.value as Kind })}
                  >
                    {kinds
                      .filter((k) => trigger(k) === trigger(n.data.kind))
                      .map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                  </select>
                  <label>
                    {trigger(n.data.kind) || n.data.kind === "Condition"
                      ? "Contains any keyword (comma separated)"
                      : n.data.kind === "Tracked link"
                        ? "HTTPS destination"
                        : n.data.kind === "Add tag"
                          ? "Tag"
                          : "Message"}
                    <textarea
                      value={n.data.value}
                      onChange={(e) => edit({ value: e.target.value })}
                    />
                  </label>
                  {n.data.kind === "Comment" && (
                    <label>
                      Post or reel ID
                      <input
                        value={n.data.post}
                        placeholder="All posts and reels"
                        onChange={(e) => edit({ post: e.target.value })}
                      />
                    </label>
                  )}
                  <button
                    onClick={() =>
                      change({ edges: f.edges.filter((e) => e.source !== sel) })
                    }
                  >
                    Disconnect outputs
                  </button>
                  {!trigger(n.data.kind) && (
                    <button
                      onClick={() =>
                        change({
                          nodes: f.nodes.filter((x) => x !== n),
                          edges: f.edges.filter(
                            (e) => e.target !== sel && e.source !== sel,
                          ),
                        })
                      }
                    >
                      <Trash2 />
                      Remove
                    </button>
                  )}
                </>
              )}
              <select value="" onChange={(e) => add(e.target.value as Kind)}>
                <option value="" disabled>
                  + Add step
                </option>
                {kinds.slice(2).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <p>
                Drag between dots to connect steps. A comment allows one private
                reply.
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
