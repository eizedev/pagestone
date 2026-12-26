// One small diagram of each kind Mermaid draws, for the tests that run every kind.

/** The date `days` from today, as a gantt chart writes it, so a chart spans today. */
function day(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** A gantt chart that spans today, where Mermaid would draw its line at today's date. */
export const GANTT_TODAY = `gantt\n  dateFormat YYYY-MM-DD\n  section A\n  Task :a1, ${day(-2)}, ${day(2)}`;

/** A source of each kind, by its name. */
export const KINDS: Record<string, string> = {
  flowchart: "flowchart LR\n  A[Order] -->|pays| B[Invoice]\n  B --> C{Paid?}",
  sequence: "sequenceDiagram\n  Alice->>Bob: Hello\n  Note right of Bob: a note",
  class: "classDiagram\n  class Order\n  Order : +total()\n  Order <|-- Invoice",
  state: "stateDiagram-v2\n  [*] --> Open\n  Open --> Closed",
  er: "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
  gantt: GANTT_TODAY,
  pie: 'pie\n  "Up" : 99\n  "Down" : 1',
  mindmap: "mindmap\n  root\n    A\n    B",
  timeline: "timeline\n  2025 : Start\n  2026 : Release",
  quadrant: "quadrantChart\n  title Reach\n  quadrant-1 Expand\n  A: [0.3, 0.6]",
  xychart: 'xychart-beta\n  title "Sales"\n  x-axis [a, b]\n  bar [1, 2]',
  c4: 'C4Context\n  Person(a, "Customer")\n  System(b, "Shop")\n  Rel(a, b, "Uses")',
  git: "gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  merge dev",
  journey: "journey\n  title My day\n  section Work\n    Write: 5: Me",
  requirement: "requirementDiagram\n  requirement r1 {\n    id: 1\n    text: works\n  }",
  block: "block-beta\n  a b c",
  sankey: "sankey-beta\nA,B,10\nA,C,5",
  kanban: "kanban\n  Todo\n    t1[Write]",
  packet: 'packet-beta\n  0-15: "Source"\n  16-31: "Destination"',
  radar: "radar-beta\n  axis a, b, c\n  curve x{1, 2, 3}",
  architecture:
    "architecture-beta\n  service db(database)[DB]\n  service api(server)[API]\n  db:L -- R:api",
  usecase: "usecase-beta\n  actor User\n  User --> Login",
  treemap: 'treemap-beta\n"Costs"\n  "Staff": 3\n  "Rent": 1',
  treeView: 'treeView-beta\n  "src"\n    "index.ts"',
  venn: 'venn-beta\n  set A\n  set B\n  union A,B["Both"]',
  ishikawa: "ishikawa-beta\n    Blurry\n    Process\n        Focus",
  wardley: "wardley-beta\n  title Tea\n  component Cup [0.79, 0.61]",
  cynefin: 'cynefin-beta\n  complex\n    "Culture"\n  clear\n    "Invoices"',
  eventmodeling: "eventmodeling\n\ntf 01 ui Cart\ntf 02 cmd AddItem\ntf 03 evt ItemAdded",
  railroad: 'railroad-beta\n  digit = sequence(terminal("0"), nonterminal("rest")) ;',
  swimlane: "swimlane-beta LR\n  subgraph Sales\n    a[Offer] --> b[Order]\n  end",
  zenuml: "zenuml\n  A.method()",
  agentflow: "agentflow\n  A --> B",
  yaml: "yaml\na: 1",
  json: 'json\n{"a": [1, 2]}',
};
