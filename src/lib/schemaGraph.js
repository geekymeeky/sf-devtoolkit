// Schema diagram: an object's lookup and master-detail relationships, one or two hops
// out, laid out in columns (children on the left, parents on the right) without a graph
// library. Also builds the opt-in field-usage queries.

const SYSTEM_LOOKUPS = new Set(['CreatedById', 'LastModifiedById', 'OwnerId', 'MasterRecordId']);
const NOISY_CHILD = /(History|Share|Feed|ChangeEvent|Event|Tag|__hd|__x)$/;
const NOISY_OBJECTS = new Set([
  'ProcessInstance',
  'ProcessInstanceHistory',
  'AttachedContentDocument',
  'CombinedAttachment',
  'ContentDocumentLink',
  'EntitySubscription',
  'NoteAndAttachment',
  'OpenActivity',
  'ActivityHistory',
  'RecordAction',
  'FlowRecordRelation',
  'TopicAssignment',
  'DuplicateRecordItem',
  'EmailMessage',
  'CollaborationGroupRecord',
  'FeedComment',
]);

const isMasterDetail = f =>
  !!f.cascadeDelete || (f.relationshipOrder !== null && f.relationshipOrder !== undefined);

/**
 * Relationships of one object from its describe.
 * @returns {{outgoing: Array<{target, field, kind}>, incoming: Array<{source, field, kind}>}}
 */
export function relationshipsOf(describe, { hideSystem = true } = {}) {
  const outgoing = [];
  for (const f of describe.fields || []) {
    if (f.type !== 'reference' || !f.referenceTo?.length) continue;
    if (hideSystem && SYSTEM_LOOKUPS.has(f.name)) continue;
    for (const target of f.referenceTo) {
      outgoing.push({
        target,
        field: f.name,
        kind: isMasterDetail(f) ? 'master-detail' : 'lookup',
      });
    }
  }
  const incoming = [];
  for (const c of describe.childRelationships || []) {
    if (!c.relationshipName || !c.childSObject) continue;
    if (hideSystem && (NOISY_CHILD.test(c.childSObject) || NOISY_OBJECTS.has(c.childSObject)))
      continue;
    if (hideSystem && SYSTEM_LOOKUPS.has(c.field)) continue;
    incoming.push({
      source: c.childSObject,
      field: c.field,
      kind: c.cascadeDelete ? 'master-detail' : 'lookup',
    });
  }
  return { outgoing, incoming };
}

const rank = (name, kind) => (kind === 'master-detail' ? 0 : 2) + (/__c$/.test(name) ? 0 : 1);

/**
 * Build the graph by walking describes outward from `root`.
 * @param {string} root
 * @param {(name: string) => Promise<object|null>} describe  cached describe lookup
 * @param {{hops?: number, maxPerNode?: number, maxNodes?: number, hideSystem?: boolean, known?: Set<string>}} opts
 * @returns {Promise<{nodes: Array<{id, layer, custom}>, edges: Array<{from, to, fields: string[], kind}>}>}
 */
export async function buildSchemaGraph(root, describe, opts = {}) {
  const { hops = 1, maxPerNode = 12, maxNodes = 40, hideSystem = true, known = null } = opts;
  const nodes = new Map([[root, { id: root, layer: 0, custom: /__c$/.test(root) }]]);
  const edges = new Map(); // "from>to" -> edge (from = child holding the field, to = parent)
  const addEdge = (from, to, field, kind) => {
    const key = `${from}>${to}`;
    const e = edges.get(key) || { from, to, fields: [], kind: 'lookup' };
    if (!e.fields.includes(field)) e.fields.push(field);
    if (kind === 'master-detail') e.kind = 'master-detail';
    edges.set(key, e);
  };
  let frontier = [root];
  for (let hop = 1; hop <= hops && frontier.length; hop++) {
    const next = [];
    for (const name of frontier) {
      const d = await describe(name);
      if (!d) continue;
      const { outgoing, incoming } = relationshipsOf(d, { hideSystem });
      const layer = nodes.get(name).layer;
      const neighbors = [
        ...outgoing.map(o => ({ other: o.target, field: o.field, kind: o.kind, dir: 1 })),
        ...incoming.map(i => ({ other: i.source, field: i.field, kind: i.kind, dir: -1 })),
      ]
        .filter(n => n.other !== name && (!known || known.has(n.other)))
        .sort(
          (a, b) => rank(a.other, a.kind) - rank(b.other, b.kind) || a.other.localeCompare(b.other)
        );
      let added = 0;
      for (const n of neighbors) {
        const isNew = !nodes.has(n.other);
        if (isNew) {
          if (added >= maxPerNode || nodes.size >= maxNodes) continue;
          nodes.set(n.other, { id: n.other, layer: layer + n.dir, custom: /__c$/.test(n.other) });
          next.push(n.other);
          added++;
        }
        if (n.dir === 1) addEdge(name, n.other, n.field, n.kind);
        else addEdge(n.other, name, n.field, n.kind);
      }
    }
    frontier = next;
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * Column layout: children left of their parents. Within a column, nodes are ordered by
 * the average position of their neighbors in already-placed columns, which keeps most
 * edges from crossing.
 */
export function layoutSchema(
  graph,
  { colWidth = 230, rowHeight = 46, nodeWidth = 170, nodeHeight = 30 } = {}
) {
  const layers = new Map();
  for (const n of graph.nodes) {
    if (!layers.has(n.layer)) layers.set(n.layer, []);
    layers.get(n.layer).push(n);
  }
  const order = [...layers.keys()].sort((a, b) => a - b);
  const minLayer = order[0] ?? 0;
  const pos = new Map();
  const neighbors = id =>
    graph.edges.flatMap(e => (e.from === id ? [e.to] : e.to === id ? [e.from] : []));
  // Place layer 0 first, then outwards in both directions.
  const sequence = [
    0,
    ...order.filter(l => l > 0),
    ...order.filter(l => l < 0).sort((a, b) => b - a),
  ];
  const maxRows = Math.max(1, ...[...layers.values()].map(l => l.length));
  for (const l of sequence) {
    const list = layers.get(l);
    if (!list) continue;
    const bary = n => {
      const ys = neighbors(n.id)
        .filter(id => pos.has(id))
        .map(id => pos.get(id).y);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity;
    };
    list.sort((a, b) => bary(a) - bary(b) || a.id.localeCompare(b.id));
    const offset = ((maxRows - list.length) * rowHeight) / 2;
    list.forEach((n, i) => {
      pos.set(n.id, { x: (l - minLayer) * colWidth, y: offset + i * rowHeight });
    });
  }
  const nodes = graph.nodes.map(n => ({ ...n, ...pos.get(n.id), w: nodeWidth, h: nodeHeight }));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const edges = graph.edges.map(e => {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    // Child (from) on the left, parent (to) on the right; same-column edges loop out.
    const sameCol = a.x === b.x;
    const x1 = a.x + (a.x <= b.x ? nodeWidth : 0);
    const x2 = b.x + (a.x <= b.x ? 0 : nodeWidth);
    const y1 = a.y + nodeHeight / 2;
    const y2 = b.y + nodeHeight / 2;
    const bend = sameCol ? 60 : Math.max(30, Math.abs(x2 - x1) / 2);
    const c1 = sameCol ? x1 + bend : x1 + (x2 >= x1 ? bend : -bend);
    const c2 = sameCol ? x2 + bend : x2 - (x2 >= x1 ? bend : -bend);
    return { ...e, path: `M${x1},${y1} C${c1},${y1} ${c2},${y2} ${x2},${y2}` };
  });
  const width = (order.length ? order[order.length - 1] - minLayer : 0) * colWidth + nodeWidth;
  const height = maxRows * rowHeight;
  return { nodes, edges, width, height };
}

const NO_COUNT_TYPES = new Set([
  'boolean',
  'id',
  'textarea',
  'base64',
  'location',
  'address',
  'anyType',
  'complexvalue',
]);

/** Fields whose fill rate can be measured with COUNT() ... WHERE field != null. */
export function usageFields(describe, max = 60) {
  return (describe.fields || [])
    .filter(f => f.filterable !== false && !NO_COUNT_TYPES.has(f.type) && !f.calculated)
    .slice(0, max)
    .map(f => ({ name: f.name, label: f.label, type: f.type }));
}

export const countQuery = (object, field) =>
  field ? `SELECT COUNT() FROM ${object} WHERE ${field} != null` : `SELECT COUNT() FROM ${object}`;
