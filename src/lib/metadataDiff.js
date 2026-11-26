// Cross-org metadata comparison and package.xml manifest edits (pure, unit-tested).
// A diff row: { name, category, status, sourceVal, targetVal } where status is
// MISSING_IN_TARGET | MISSING_IN_SOURCE | MODIFIED | IDENTICAL.

const fieldSig = f => `${f.type}${f.length ? `(${f.length})` : ''}`;

/** Generic two-way comparison of keyed items. */
function compareMaps(mapA, mapB, { name, category, fmt, absent, compare = true, isChanged }) {
  const keys = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();
  return keys.map(key => {
    const a = mapA.get(key);
    const b = mapB.get(key);
    const row = {
      name: name(key),
      category: typeof category === 'function' ? category(a || b) : category,
    };
    if (a && !b)
      return { ...row, status: 'MISSING_IN_TARGET', sourceVal: fmt(a), targetVal: absent };
    if (!a && b)
      return { ...row, status: 'MISSING_IN_SOURCE', sourceVal: absent, targetVal: fmt(b) };
    const changed = compare && (isChanged ? isChanged(a, b) : fmt(a) !== fmt(b));
    return {
      ...row,
      status: changed ? 'MODIFIED' : 'IDENTICAL',
      sourceVal: fmt(a),
      targetVal: fmt(b),
    };
  });
}

/** Field-by-field comparison of one object's describe in two orgs (type and length). */
export function diffSObjectFields(descA, descB) {
  const mapA = new Map((descA?.fields || []).map(f => [f.name, f]));
  const mapB = new Map((descB?.fields || []).map(f => [f.name, f]));
  return compareMaps(mapA, mapB, {
    name: k => k,
    category: 'Field',
    fmt: fieldSig,
    absent: 'Not Present',
    isChanged: (a, b) => a.type !== b.type || a.length !== b.length,
  }).map(r =>
    r.status === 'IDENTICAL'
      ? { ...r, sourceVal: mapA.get(r.name).type, targetVal: mapB.get(r.name).type }
      : r
  );
}

const yn = v => (v ? 'Y' : 'N');
const objPermFmt = o =>
  `Read:${yn(o.PermissionsRead)}, Create:${yn(o.PermissionsCreate)}, Edit:${yn(o.PermissionsEdit)}, Del:${yn(o.PermissionsDelete)}`;
const flsFmt = f => `Read:${yn(f.PermissionsRead)}, Edit:${yn(f.PermissionsEdit)}`;

/**
 * Permission sets, object permissions and field-level security in two orgs.
 * Each input is a list of query records.
 */
export function diffPermissions({
  permA = [],
  permB = [],
  objPermA = [],
  objPermB = [],
  fieldPermA = [],
  fieldPermB = [],
}) {
  const byName = recs => new Map(recs.map(r => [r.Name, r]));
  const byObj = recs => new Map(recs.map(r => [`${r.Parent?.Name}:${r.SobjectType}`, r]));
  const byField = recs => new Map(recs.map(r => [`${r.Parent?.Name}:${r.Field}`, r]));
  return [
    ...compareMaps(byName(permA), byName(permB), {
      name: k => `PermSet: ${k}`,
      category: 'PermissionSet',
      fmt: r => r.Label || 'Present',
      absent: 'Not Present',
      compare: false,
    }),
    ...compareMaps(byObj(objPermA), byObj(objPermB), {
      name: k => `ObjPerm: ${k}`,
      category: 'ObjectPerm',
      fmt: objPermFmt,
      absent: 'Not Set',
    }),
    ...compareMaps(byField(fieldPermA), byField(fieldPermB), {
      name: k => `FLS: ${k}`,
      category: 'FLS',
      fmt: flsFmt,
      absent: 'Not Set',
    }),
  ];
}

/** Which components of one metadata type exist in each org. */
export function diffComponents(itemsA, itemsB, type) {
  return compareMaps(new Map(itemsA.map(i => [i.name, i])), new Map(itemsB.map(i => [i.name, i])), {
    name: k => k,
    category: type,
    fmt: i => i.label || 'Present',
    absent: 'Not Present',
    compare: false,
  });
}

/** Filter for the diff table: all | diffs_only | missing_target | modified. */
export function filterDiffResults(results, filter) {
  return (results || []).filter(r => {
    if (filter === 'diffs_only') return r.status !== 'IDENTICAL';
    if (filter === 'missing_target') return r.status === 'MISSING_IN_TARGET';
    if (filter === 'modified') return r.status === 'MODIFIED';
    return true;
  });
}

const cloneManifest = m => new Map([...m].map(([k, v]) => [k, new Set(v)]));

/**
 * Add what's missing or changed in the target to the manifest.
 * @returns {{manifest: Map<string, Set<string>>, added: number}}
 */
export function addDeltaToManifest(manifest, results, mode, { sobject, metadataType } = {}) {
  const missing = (results || []).filter(
    r => r.status === 'MISSING_IN_TARGET' || r.status === 'MODIFIED'
  );
  const next = cloneManifest(manifest);
  if (!missing.length) return { manifest: next, added: 0 };
  const add = (type, members) => {
    if (!next.has(type)) next.set(type, new Set());
    members.forEach(m => next.get(type).add(m));
  };
  if (mode === 'sobject')
    add(
      'CustomField',
      missing.map(r => `${sobject}.${r.name}`)
    );
  else if (mode === 'permissions')
    add(
      'PermissionSet',
      missing.filter(r => r.category === 'PermissionSet').map(r => r.name.replace('PermSet: ', ''))
    );
  else
    add(
      metadataType,
      missing.map(r => r.name)
    );
  return { manifest: next, added: missing.length };
}

/**
 * Toggle one member. A wildcard ("*") selection expands to every item of the type
 * first, so unchecking one item keeps the rest.
 */
export function toggleManifestMember(manifest, type, member, allNames) {
  const next = cloneManifest(manifest);
  if (!next.has(type)) next.set(type, new Set());
  const set = next.get(type);
  if (set.has('*')) {
    set.delete('*');
    allNames.forEach(n => set.add(n));
    set.delete(member);
  } else if (set.has(member)) {
    set.delete(member);
  } else {
    set.add(member);
  }
  if (set.size === 0) next.delete(type);
  return next;
}

/**
 * Select or clear every visible item of a type. Without a search filter, "select all"
 * becomes a wildcard so new components are included too.
 */
export function toggleManifestAll(manifest, type, visibleNames, { filtered }) {
  const next = cloneManifest(manifest);
  const set = next.get(type) || new Set();
  const allSelected =
    set.has('*') || (visibleNames.length > 0 && visibleNames.every(n => set.has(n)));
  if (allSelected) next.delete(type);
  else if (!filtered) next.set(type, new Set(['*']));
  else {
    visibleNames.forEach(n => set.add(n));
    next.set(type, set);
  }
  return next;
}

export const manifestSize = manifest =>
  Array.from(manifest.values()).reduce((acc, set) => acc + set.size, 0);
