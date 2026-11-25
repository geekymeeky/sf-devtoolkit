import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import { buildPackageXml } from '../../lib/metadataApi.js';
import { UsedBy } from './metadata/UsedBy.jsx';
import { DeployDialog } from './metadata/DeployDialog.jsx';
import { setPendingQuery } from './QueryPanel.jsx';
import * as exportUtils from '../../lib/exportUtils.js';

export function MetadataPanel({ param } = {}) {
  const { toast, navigate, getActiveOrg } = useApp();
  const [org, setOrg] = useState(null);
  const [apiVer, setApiVer] = useState('v66.0');
  const [deployOpen, setDeployOpen] = useState(false);
  useEffect(() => {
    sfClient.apiVersion().then(setApiVer);
  }, []);
  const [allOrgs, setAllOrgs] = useState({});

  // Pane 1: Types
  const [selectedType, setSelectedType] = useState(null);
  const [typeSearch, setTypeSearch] = useState('');

  // Pane 2: Items
  const [items, setItems] = useState([]);
  const [itemSearch, setItemSearch] = useState('');
  const [loadingItems, setLoadingItems] = useState(false);
  const [errorItems, setErrorItems] = useState(null);

  // Selection / Manifest (Map of typeName -> Set of itemNames)
  const [manifest, setManifest] = useState(new Map());
  const [viewMode, setViewMode] = useState('manifest'); // 'manifest', 'details', 'diff'

  // Detail
  const [selectedItem, setSelectedItem] = useState(null);

  // SObject Field Describe & SOQL Generator State
  const [sobjectDescribe, setSobjectDescribe] = useState(null);
  const [loadingDescribe, setLoadingDescribe] = useState(false);
  const [selectedFields, setSelectedFields] = useState(new Set());
  const [fieldFilter, setFieldFilter] = useState('');

  // Omni Cross-Org Metadata Diff State
  const [diffSourceOrgId, setDiffSourceOrgId] = useState('');
  const [diffTargetOrgId, setDiffTargetOrgId] = useState('');
  const [diffMode, setDiffMode] = useState('sobject'); // 'sobject', 'permissions', 'component'
  const [diffSObject, setDiffSObject] = useState('Account');
  const [diffMetadataType, setDiffMetadataType] = useState('ApexClass');
  const [diffPermSetFilter, setDiffPermSetFilter] = useState('');
  const [diffResults, setDiffResults] = useState(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffFilter, setDiffFilter] = useState('diffs_only'); // 'all', 'diffs_only', 'missing_target', 'modified'

  useEffect(() => {
    const init = async () => {
      const active = await getActiveOrg();
      setOrg(active);
      const loadedOrgs = await storage.getOrgs();
      setAllOrgs(loadedOrgs);
      const ids = Object.keys(loadedOrgs);
      if (ids.length > 0) {
        setDiffSourceOrgId(active?.id || ids[0]);
        setDiffTargetOrgId(ids.find(id => id !== (active?.id || ids[0])) || ids[0]);
      }
    };
    init();
  }, []);

  const handleSelectType = async typeDef => {
    setSelectedType(typeDef);
    setItems([]);
    setLoadingItems(true);
    setErrorItems(null);
    setItemSearch('');
    setSelectedItem(null);
    setSobjectDescribe(null);
    setViewMode('manifest');

    try {
      const fetched = await sfClient.listMetadataItems(org, typeDef);
      setItems(fetched.sort((a, b) => (a.name || '').localeCompare(b.name || '')));
    } catch (e) {
      setErrorItems(e.message);
    }
    setLoadingItems(false);
  };

  const handleSelectItem = async item => {
    setSelectedItem(item);
    setViewMode('details');
    setSobjectDescribe(null);
    setSelectedFields(new Set());
    setFieldFilter('');

    if (selectedType?.type === 'CustomObject' || item.isStandard) {
      setLoadingDescribe(true);
      try {
        const desc = await sfClient.describeSObject(org, item.name);
        setSobjectDescribe(desc);
        if (desc.fields) {
          const defaultSet = new Set();
          desc.fields.forEach(f => {
            if (['id', 'name'].includes(f.name.toLowerCase())) defaultSet.add(f.name);
          });
          setSelectedFields(defaultSet);
        }
      } catch (e) {
        console.warn('Failed to describe SObject:', e);
      } finally {
        setLoadingDescribe(false);
      }
    }
  };

  // Deep link: #/metadata/<ObjectApiName> opens that object's fields.
  useEffect(() => {
    if (!org || !param) return;
    if (selectedType?.type !== 'CustomObject') {
      const t = sfClient.METADATA_TYPES.find(x => x.type === 'CustomObject');
      if (t) handleSelectType(t);
      return;
    }
    const item = items.find(x => x.name.toLowerCase() === param.toLowerCase());
    if (item && selectedItem?.name !== item.name) handleSelectItem(item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org, param, selectedType, items]);

  const toggleManifestItem = (type, member) => {
    const newManifest = new Map(manifest);
    if (!newManifest.has(type)) newManifest.set(type, new Set());

    const set = newManifest.get(type);
    if (set.has('*')) {
      set.delete('*');
      items.forEach(i => set.add(i.name));
      set.delete(member);
      if (set.size === 0) newManifest.delete(type);
    } else if (set.has(member)) {
      set.delete(member);
      if (set.size === 0) newManifest.delete(type);
    } else {
      set.add(member);
    }
    setManifest(newManifest);
    setViewMode('manifest');
  };

  const toggleAllVisible = () => {
    if (!selectedType) return;
    const typeName = selectedType.type;
    const newManifest = new Map(manifest);
    if (!newManifest.has(typeName)) newManifest.set(typeName, new Set());

    const set = newManifest.get(typeName);
    const visibleNames = filteredItems.map(i => i.name);

    const allSelected =
      set.has('*') || (filteredItems.length > 0 && visibleNames.every(n => set.has(n)));
    if (allSelected) {
      newManifest.delete(typeName);
    } else {
      if (!itemSearch) {
        newManifest.set(typeName, new Set(['*']));
      } else {
        visibleNames.forEach(n => set.add(n));
      }
    }
    setManifest(newManifest);
    setViewMode('manifest');
  };

  const clearManifest = () => setManifest(new Map());

  const generatePackageXml = () => buildPackageXml(manifest, apiVer);

  const copyManifest = async () => {
    await navigator.clipboard.writeText(generatePackageXml());
    toast('Copied package.xml to clipboard', 'success');
  };

  const downloadManifest = () => {
    const blob = new Blob([generatePackageXml()], { type: 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'package.xml';
    a.click();
    URL.revokeObjectURL(url);
  };

  const openInSalesforce = item => {
    if (!org || !org.instanceUrl) return;
    let url;
    if (item.id && /^[a-zA-Z0-9]{15,18}$/.test(item.id)) {
      url = `${org.instanceUrl}/${item.id}`;
    } else {
      url = `${org.instanceUrl}/lightning/setup/ObjectManager/${item.name}/Details/view`;
    }
    window.open(url, '_blank');
  };

  const toggleFieldSelect = fieldName => {
    const next = new Set(selectedFields);
    if (next.has(fieldName)) next.delete(fieldName);
    else next.add(fieldName);
    setSelectedFields(next);
  };

  const toggleAllFields = () => {
    if (!sobjectDescribe?.fields) return;
    if (selectedFields.size === sobjectDescribe.fields.length) {
      setSelectedFields(new Set());
    } else {
      setSelectedFields(new Set(sobjectDescribe.fields.map(f => f.name)));
    }
  };

  const handleBuildQuery = () => {
    if (!selectedItem) return;
    const fields = selectedFields.size > 0 ? Array.from(selectedFields).join(', ') : 'Id, Name';
    const soql = `SELECT ${fields}\nFROM ${selectedItem.name}\nLIMIT 50`;
    setPendingQuery(soql);
    navigate('query');
  };

  // Omni Cross-Org Diff Runner
  const runCrossOrgDiff = async () => {
    if (!diffSourceOrgId || !diffTargetOrgId) {
      toast('Select both Source and Target orgs first.', 'error');
      return;
    }
    const sourceOrg = allOrgs[diffSourceOrgId];
    const targetOrg = allOrgs[diffTargetOrgId];
    if (!sourceOrg || !targetOrg) return;

    setLoadingDiff(true);
    setDiffResults(null);

    try {
      if (diffMode === 'sobject') {
        const objName = diffSObject.trim() || 'Account';
        const [descA, descB] = await Promise.all([
          sfClient.describeSObject(sourceOrg, objName).catch(() => null),
          sfClient.describeSObject(targetOrg, objName).catch(() => null),
        ]);

        if (!descA && !descB) {
          throw new Error(`Could not fetch SObject '${objName}' from either org.`);
        }

        const fieldsA = descA?.fields || [];
        const fieldsB = descB?.fields || [];

        const mapA = new Map(fieldsA.map(f => [f.name, f]));
        const mapB = new Map(fieldsB.map(f => [f.name, f]));

        const allNames = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();

        const results = allNames.map(name => {
          const fA = mapA.get(name);
          const fB = mapB.get(name);

          if (fA && !fB) {
            return {
              name,
              category: 'Field',
              status: 'MISSING_IN_TARGET',
              sourceVal: `${fA.type}${fA.length ? `(${fA.length})` : ''}`,
              targetVal: 'Not Present',
            };
          }
          if (!fA && fB) {
            return {
              name,
              category: 'Field',
              status: 'MISSING_IN_SOURCE',
              sourceVal: 'Not Present',
              targetVal: `${fB.type}${fB.length ? `(${fB.length})` : ''}`,
            };
          }

          const typeMismatch = fA.type !== fB.type || fA.length !== fB.length;
          if (typeMismatch) {
            return {
              name,
              category: 'Field',
              status: 'MODIFIED',
              sourceVal: `${fA.type}${fA.length ? `(${fA.length})` : ''}`,
              targetVal: `${fB.type}${fB.length ? `(${fB.length})` : ''}`,
            };
          }

          return {
            name,
            category: 'Field',
            status: 'IDENTICAL',
            sourceVal: `${fA.type}`,
            targetVal: `${fB.type}`,
          };
        });

        setDiffResults(results);
      } else if (diffMode === 'permissions') {
        const permSetFilter = diffPermSetFilter.trim();
        const qPerm = permSetFilter
          ? `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false AND Name = '${permSetFilter}'`
          : `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false LIMIT 100`;

        const [permA, permB, objPermA, objPermB, fieldPermA, fieldPermB] = await Promise.all([
          sfClient.query(sourceOrg, qPerm).catch(() => ({ records: [] })),
          sfClient.query(targetOrg, qPerm).catch(() => ({ records: [] })),
          sfClient
            .query(
              sourceOrg,
              `SELECT Parent.Name, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions LIMIT 1000`
            )
            .catch(() => ({ records: [] })),
          sfClient
            .query(
              targetOrg,
              `SELECT Parent.Name, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions LIMIT 1000`
            )
            .catch(() => ({ records: [] })),
          sfClient
            .query(
              sourceOrg,
              `SELECT Parent.Name, SobjectType, Field, PermissionsRead, PermissionsEdit FROM FieldPermissions LIMIT 1000`
            )
            .catch(() => ({ records: [] })),
          sfClient
            .query(
              targetOrg,
              `SELECT Parent.Name, SobjectType, Field, PermissionsRead, PermissionsEdit FROM FieldPermissions LIMIT 1000`
            )
            .catch(() => ({ records: [] })),
        ]);

        const pSetA = new Map((permA.records || []).map(r => [r.Name, r]));
        const pSetB = new Map((permB.records || []).map(r => [r.Name, r]));

        const objMapA = new Map(
          (objPermA.records || []).map(r => [`${r.Parent?.Name}:${r.SobjectType}`, r])
        );
        const objMapB = new Map(
          (objPermB.records || []).map(r => [`${r.Parent?.Name}:${r.SobjectType}`, r])
        );

        const fieldMapA = new Map(
          (fieldPermA.records || []).map(r => [`${r.Parent?.Name}:${r.Field}`, r])
        );
        const fieldMapB = new Map(
          (fieldPermB.records || []).map(r => [`${r.Parent?.Name}:${r.Field}`, r])
        );

        const results = [];

        // Permission Set Existence
        const allPermNames = Array.from(new Set([...pSetA.keys(), ...pSetB.keys()])).sort();
        for (const name of allPermNames) {
          const itemA = pSetA.get(name);
          const itemB = pSetB.get(name);
          if (itemA && !itemB) {
            results.push({
              name: `PermSet: ${name}`,
              category: 'PermissionSet',
              status: 'MISSING_IN_TARGET',
              sourceVal: itemA.Label || 'Present',
              targetVal: 'Not Present',
            });
          } else if (!itemA && itemB) {
            results.push({
              name: `PermSet: ${name}`,
              category: 'PermissionSet',
              status: 'MISSING_IN_SOURCE',
              sourceVal: 'Not Present',
              targetVal: itemB.Label || 'Present',
            });
          } else {
            results.push({
              name: `PermSet: ${name}`,
              category: 'PermissionSet',
              status: 'IDENTICAL',
              sourceVal: itemA.Label || 'Present',
              targetVal: itemB.Label || 'Present',
            });
          }
        }

        // Object Permissions
        const allObjKeys = Array.from(new Set([...objMapA.keys(), ...objMapB.keys()])).sort();
        for (const key of allObjKeys) {
          const oA = objMapA.get(key);
          const oB = objMapB.get(key);
          const fmt = o =>
            o
              ? `Read:${o.PermissionsRead ? 'Y' : 'N'}, Create:${o.PermissionsCreate ? 'Y' : 'N'}, Edit:${o.PermissionsEdit ? 'Y' : 'N'}, Del:${o.PermissionsDelete ? 'Y' : 'N'}`
              : 'Not Set';
          if (oA && !oB) {
            results.push({
              name: `ObjPerm: ${key}`,
              category: 'ObjectPerm',
              status: 'MISSING_IN_TARGET',
              sourceVal: fmt(oA),
              targetVal: 'Not Set',
            });
          } else if (!oA && oB) {
            results.push({
              name: `ObjPerm: ${key}`,
              category: 'ObjectPerm',
              status: 'MISSING_IN_SOURCE',
              sourceVal: 'Not Set',
              targetVal: fmt(oB),
            });
          } else {
            const isMismatch = fmt(oA) !== fmt(oB);
            results.push({
              name: `ObjPerm: ${key}`,
              category: 'ObjectPerm',
              status: isMismatch ? 'MODIFIED' : 'IDENTICAL',
              sourceVal: fmt(oA),
              targetVal: fmt(oB),
            });
          }
        }

        // Field Level Security (FLS)
        const allFieldKeys = Array.from(new Set([...fieldMapA.keys(), ...fieldMapB.keys()])).sort();
        for (const key of allFieldKeys) {
          const fA = fieldMapA.get(key);
          const fB = fieldMapB.get(key);
          const fmt = f =>
            f
              ? `Read:${f.PermissionsRead ? 'Y' : 'N'}, Edit:${f.PermissionsEdit ? 'Y' : 'N'}`
              : 'Not Set';
          if (fA && !fB) {
            results.push({
              name: `FLS: ${key}`,
              category: 'FLS',
              status: 'MISSING_IN_TARGET',
              sourceVal: fmt(fA),
              targetVal: 'Not Set',
            });
          } else if (!fA && fB) {
            results.push({
              name: `FLS: ${key}`,
              category: 'FLS',
              status: 'MISSING_IN_SOURCE',
              sourceVal: 'Not Set',
              targetVal: fmt(fB),
            });
          } else {
            const isMismatch = fmt(fA) !== fmt(fB);
            results.push({
              name: `FLS: ${key}`,
              category: 'FLS',
              status: isMismatch ? 'MODIFIED' : 'IDENTICAL',
              sourceVal: fmt(fA),
              targetVal: fmt(fB),
            });
          }
        }

        setDiffResults(results);
      } else {
        const typeDef =
          sfClient.METADATA_TYPES.find(t => t.type === diffMetadataType) ||
          sfClient.METADATA_TYPES[0];
        const [itemsA, itemsB] = await Promise.all([
          sfClient.listMetadataItems(sourceOrg, typeDef).catch(() => []),
          sfClient.listMetadataItems(targetOrg, typeDef).catch(() => []),
        ]);

        const mapA = new Map(itemsA.map(i => [i.name, i]));
        const mapB = new Map(itemsB.map(i => [i.name, i]));

        const allNames = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();

        const results = allNames.map(name => {
          const itemA = mapA.get(name);
          const itemB = mapB.get(name);

          if (itemA && !itemB) {
            return {
              name,
              category: typeDef.type,
              status: 'MISSING_IN_TARGET',
              sourceVal: itemA.label || 'Present',
              targetVal: 'Not Present',
            };
          }
          if (!itemA && itemB) {
            return {
              name,
              category: typeDef.type,
              status: 'MISSING_IN_SOURCE',
              sourceVal: 'Not Present',
              targetVal: itemB.label || 'Present',
            };
          }
          return {
            name,
            category: typeDef.type,
            status: 'IDENTICAL',
            sourceVal: itemA.label || 'Present',
            targetVal: itemB.label || 'Present',
          };
        });

        setDiffResults(results);
      }
    } catch (e) {
      toast(`Diff failed: ${e.message}`, 'error');
    } finally {
      setLoadingDiff(false);
    }
  };

  const handleGenerateDeltaManifest = () => {
    if (!diffResults) return;
    const missing = diffResults.filter(
      r => r.status === 'MISSING_IN_TARGET' || r.status === 'MODIFIED'
    );
    if (missing.length === 0) {
      toast('No missing or modified components found to add to manifest.', 'info');
      return;
    }

    const newManifest = new Map(manifest);
    if (diffMode === 'sobject') {
      const typeName = 'CustomField';
      if (!newManifest.has(typeName)) newManifest.set(typeName, new Set());
      const set = newManifest.get(typeName);
      missing.forEach(r => set.add(`${diffSObject}.${r.name}`));
    } else if (diffMode === 'permissions') {
      const typeName = 'PermissionSet';
      if (!newManifest.has(typeName)) newManifest.set(typeName, new Set());
      const set = newManifest.get(typeName);
      missing
        .filter(r => r.category === 'PermissionSet')
        .forEach(r => set.add(r.name.replace('PermSet: ', '')));
    } else {
      const typeName = diffMetadataType;
      if (!newManifest.has(typeName)) newManifest.set(typeName, new Set());
      const set = newManifest.get(typeName);
      missing.forEach(r => set.add(r.name));
    }

    setManifest(newManifest);
    setViewMode('manifest');
    toast(`Added delta items to package.xml!`, 'success');
  };

  if (!org) {
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to browse its metadata and build packages.</p>
      </div>
    );
  }

  // Filter Types
  const filteredTypes = sfClient.METADATA_TYPES.filter(
    t =>
      t.label.toLowerCase().includes(typeSearch.toLowerCase()) ||
      t.type.toLowerCase().includes(typeSearch.toLowerCase())
  );

  // Group Types
  const groupedTypes = {};
  for (const t of filteredTypes) {
    if (!groupedTypes[t.group]) groupedTypes[t.group] = [];
    groupedTypes[t.group].push(t);
  }

  // Filter Items
  const filteredItems = items.filter(i => {
    const s = itemSearch.toLowerCase();
    if (!s) return true;
    return (i.name || '').toLowerCase().includes(s) || (i.label || '').toLowerCase().includes(s);
  });

  const totalSelected = Array.from(manifest.values()).reduce((acc, set) => acc + set.size, 0);

  const filteredDiffResults = (diffResults || []).filter(r => {
    if (diffFilter === 'diffs_only') return r.status !== 'IDENTICAL';
    if (diffFilter === 'missing_target') return r.status === 'MISSING_IN_TARGET';
    if (diffFilter === 'modified') return r.status === 'MODIFIED';
    return true;
  });

  return (
    <>
      <div className="panel-header" style={{ paddingBottom: '16px' }}>
        <div>
          <h1 className="panel-title">Metadata Explorer &amp; Omni-Diff</h1>
          <div className="panel-subtitle">
            Explore Tooling API, SObjects &amp; compare metadata/security across orgs for{' '}
            <strong style={{ color: 'var(--text)' }}>{org.label}</strong>.
          </div>
        </div>
      </div>

      <div
        style={{ display: 'flex', height: 'calc(100vh - 140px)', gap: '16px', overflow: 'hidden' }}
      >
        {/* PANE 1: Categories */}
        <div
          style={{
            width: '260px',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border)',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
            <input
              placeholder="Filter types..."
              value={typeSearch}
              onChange={e => setTypeSearch(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
            {Object.keys(groupedTypes).map(group => (
              <div key={group} style={{ marginBottom: '16px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--text-faint)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    marginBottom: '6px',
                    paddingLeft: '8px',
                  }}
                >
                  {group}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {groupedTypes[group].map(t => (
                    <button
                      key={t.type}
                      className={`object-list-item ${selectedType?.type === t.type ? 'active' : ''}`}
                      style={{ padding: '6px 8px', borderRadius: '4px' }}
                      onClick={() => handleSelectType(t)}
                    >
                      <span style={{ fontSize: '13px', fontWeight: 500 }}>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* PANE 2: Items List */}
        <div
          style={{
            width: '320px',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border)',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          {selectedType ? (
            <>
              <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
                <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '8px' }}>
                  {selectedType.label}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    placeholder="Search items..."
                    value={itemSearch}
                    onChange={e => setItemSearch(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => handleSelectType(selectedType)}
                    title="Refresh"
                  >
                    ↻
                  </button>
                </div>
              </div>

              <div
                style={{
                  padding: '8px 12px',
                  borderBottom: '1px solid var(--border-soft)',
                  background: 'var(--surface-solid)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <label
                  style={{
                    fontSize: '11.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    onChange={toggleAllVisible}
                    checked={
                      filteredItems.length > 0 &&
                      (manifest.get(selectedType.type)?.has('*') ||
                        filteredItems.every(i => manifest.get(selectedType.type)?.has(i.name)))
                    }
                  />
                  Select all visible
                </label>
                <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                  {filteredItems.length} items
                </span>
              </div>

              <div style={{ flex: 1, overflowY: 'auto' }}>
                {loadingItems ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                    Fetching from org...
                  </div>
                ) : errorItems ? (
                  <div style={{ padding: '24px', color: 'var(--danger)' }}>{errorItems}</div>
                ) : filteredItems.length === 0 ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                    No items found.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {filteredItems.map(item => {
                      const isSelected =
                        manifest.get(selectedType.type)?.has('*') ||
                        manifest.get(selectedType.type)?.has(item.name);
                      return (
                        <div
                          key={item.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '8px 12px',
                            borderBottom: '1px solid var(--border-soft)',
                            background: selectedItem?.id === item.id ? 'var(--bg)' : 'transparent',
                            cursor: 'pointer',
                          }}
                          onClick={() => handleSelectItem(item)}
                        >
                          <input
                            type="checkbox"
                            checked={!!isSelected}
                            onChange={e => {
                              e.stopPropagation();
                              toggleManifestItem(selectedType.type, item.name);
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: '13px',
                                fontWeight: 500,
                                color: 'var(--text)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {item.namespace ? `${item.namespace}__` : ''}
                              {item.name}
                            </div>
                            {item.label && (
                              <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                                {item.label}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
              Select a metadata type on the left to browse items.
            </div>
          )}
        </div>

        {/* PANE 3: Context / Manifest / Fields Describe / Cross-Org Diff */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              borderBottom: '1px solid var(--border)',
              background: 'var(--bg)',
            }}
          >
            <button
              className={`tab-btn ${viewMode === 'manifest' ? 'active' : ''}`}
              style={{
                flex: 1,
                padding: '12px',
                border: 'none',
                background: viewMode === 'manifest' ? 'var(--surface)' : 'transparent',
                borderBottom:
                  viewMode === 'manifest' ? '2px solid var(--accent)' : '2px solid transparent',
                cursor: 'pointer',
                fontWeight: 600,
              }}
              onClick={() => setViewMode('manifest')}
            >
              Package.xml ({totalSelected})
            </button>
            <button
              className={`tab-btn ${viewMode === 'details' ? 'active' : ''}`}
              style={{
                flex: 1,
                padding: '12px',
                border: 'none',
                background: viewMode === 'details' ? 'var(--surface)' : 'transparent',
                borderBottom:
                  viewMode === 'details' ? '2px solid var(--accent)' : '2px solid transparent',
                cursor: 'pointer',
                fontWeight: 600,
              }}
              onClick={() => setViewMode('details')}
              disabled={!selectedItem}
            >
              Item Details &amp; Fields
            </button>
            <button
              className={`tab-btn ${viewMode === 'diff' ? 'active' : ''}`}
              style={{
                flex: 1,
                padding: '12px',
                border: 'none',
                background: viewMode === 'diff' ? 'var(--surface)' : 'transparent',
                borderBottom:
                  viewMode === 'diff' ? '2px solid var(--accent)' : '2px solid transparent',
                cursor: 'pointer',
                fontWeight: 600,
              }}
              onClick={() => setViewMode('diff')}
            >
              Cross-org diff
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
            {viewMode === 'manifest' ? (
              totalSelected === 0 ? (
                <div className="empty-state" style={{ border: 'none', marginTop: '40px' }}>
                  <h3>Manifest is empty</h3>
                  <p>Check the boxes next to metadata items to build a package.xml manifest.</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      gap: '8px',
                      marginBottom: '16px',
                    }}
                  >
                    <button className="btn btn-sm btn-ghost" onClick={clearManifest}>
                      Clear all
                    </button>
                    <button className="btn btn-sm btn-ghost" onClick={copyManifest}>
                      Copy
                    </button>
                    <button className="btn btn-sm" onClick={downloadManifest}>
                      Download
                    </button>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => setDeployOpen(true)}
                      title="Retrieve these components from this org and deploy or validate them in another"
                    >
                      <Icon name="upload" size={13} /> Deploy to another org…
                    </button>
                  </div>
                  <pre
                    style={{
                      flex: 1,
                      background: 'var(--surface-raised)',
                      color: 'var(--text)',
                      padding: '16px',
                      borderRadius: '8px',
                      overflow: 'auto',
                      fontSize: '13px',
                      lineHeight: 1.4,
                      border: '1px solid var(--border-soft)',
                    }}
                  >
                    <code>{generatePackageXml()}</code>
                  </pre>
                </div>
              )
            ) : viewMode === 'diff' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div
                  style={{
                    display: 'flex',
                    gap: '16px',
                    alignItems: 'center',
                    background: 'var(--surface-solid)',
                    padding: '16px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-soft)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: '180px' }}>
                    <label
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--text-dim)',
                        marginBottom: '4px',
                        display: 'block',
                      }}
                    >
                      Source Org
                    </label>
                    <select
                      value={diffSourceOrgId}
                      onChange={e => setDiffSourceOrgId(e.target.value)}
                      style={{ width: '100%' }}
                    >
                      {Object.values(allOrgs).map(o => (
                        <option key={o.id} value={o.id}>
                          {o.label} ({o.username || o.env})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ fontSize: '16px', color: 'var(--accent)', fontWeight: 'bold' }}>
                    vs
                  </div>

                  <div style={{ flex: 1, minWidth: '180px' }}>
                    <label
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--text-dim)',
                        marginBottom: '4px',
                        display: 'block',
                      }}
                    >
                      Target Org
                    </label>
                    <select
                      value={diffTargetOrgId}
                      onChange={e => setDiffTargetOrgId(e.target.value)}
                      style={{ width: '100%' }}
                    >
                      {Object.values(allOrgs).map(o => (
                        <option key={o.id} value={o.id}>
                          {o.label} ({o.username || o.env})
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    className="btn btn-primary"
                    disabled={loadingDiff || !diffSourceOrgId || !diffTargetOrgId}
                    onClick={runCrossOrgDiff}
                    style={{ marginTop: '16px' }}
                  >
                    {loadingDiff ? 'Comparing…' : 'Run cross-org diff'}
                  </button>
                </div>

                <div
                  style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <select
                    value={diffMode}
                    onChange={e => setDiffMode(e.target.value)}
                    style={{ fontSize: '12px', padding: '6px 10px', fontWeight: 600 }}
                  >
                    <option value="sobject">1. SObject Fields &amp; Data Model</option>
                    <option value="permissions">2. Security, PermSets &amp; FLS</option>
                    <option value="component">3. Component Existence (All Types)</option>
                  </select>

                  {diffMode === 'sobject' && (
                    <input
                      type="text"
                      placeholder="SObject API Name (e.g. Account)"
                      value={diffSObject}
                      onChange={e => setDiffSObject(e.target.value)}
                      style={{ fontSize: '12px', padding: '6px 10px', width: '200px' }}
                    />
                  )}

                  {diffMode === 'permissions' && (
                    <input
                      type="text"
                      placeholder="PermSet Name filter (e.g. Sales_Ops)"
                      value={diffPermSetFilter}
                      onChange={e => setDiffPermSetFilter(e.target.value)}
                      style={{ fontSize: '12px', padding: '6px 10px', width: '220px' }}
                    />
                  )}

                  {diffMode === 'component' && (
                    <select
                      value={diffMetadataType}
                      onChange={e => setDiffMetadataType(e.target.value)}
                      style={{ fontSize: '12px', padding: '6px 10px' }}
                    >
                      {sfClient.METADATA_TYPES.map(t => (
                        <option key={t.type} value={t.type}>
                          {t.label} ({t.type})
                        </option>
                      ))}
                    </select>
                  )}

                  {diffResults && (
                    <select
                      value={diffFilter}
                      onChange={e => setDiffFilter(e.target.value)}
                      style={{ fontSize: '12px', padding: '6px 10px', marginLeft: 'auto' }}
                    >
                      <option value="diffs_only">
                        Differences Only ({filteredDiffResults.length})
                      </option>
                      <option value="all">Show All Items ({diffResults.length})</option>
                      <option value="missing_target">Missing in Target Only</option>
                      <option value="modified">Modified Only</option>
                    </select>
                  )}
                </div>

                {diffResults && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <h4 style={{ margin: 0, fontSize: '14px' }}>
                        Diff Results ({filteredDiffResults.length})
                      </h4>
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={handleGenerateDeltaManifest}
                        style={{ border: '1px solid var(--border)' }}
                      >
                        Add differences to package.xml <Icon name="arrowRight" size={12} />
                      </button>
                    </div>

                    <div
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        overflow: 'hidden',
                      }}
                    >
                      <table className="results-table" style={{ width: '100%', fontSize: '12px' }}>
                        <thead>
                          <tr>
                            <th style={{ width: '160px' }}>Diff Status</th>
                            <th>Scope / Component / Field</th>
                            <th>Source Org Value</th>
                            <th>Target Org Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredDiffResults.length === 0 ? (
                            <tr>
                              <td
                                colSpan={4}
                                style={{
                                  textAlign: 'center',
                                  color: 'var(--text-dim)',
                                  padding: '24px',
                                }}
                              >
                                No differences found matching current filter!
                              </td>
                            </tr>
                          ) : (
                            filteredDiffResults.map((r, idx) => (
                              <tr
                                key={idx}
                                style={{
                                  background:
                                    r.status === 'MISSING_IN_TARGET'
                                      ? 'rgba(34, 197, 94, 0.08)'
                                      : r.status === 'MODIFIED'
                                        ? 'rgba(245, 158, 11, 0.08)'
                                        : 'transparent',
                                }}
                              >
                                <td>
                                  {r.status === 'MISSING_IN_TARGET' && (
                                    <span
                                      className="pill"
                                      style={{
                                        background: 'rgba(34, 197, 94, 0.2)',
                                        color: '#4ade80',
                                        borderColor: 'transparent',
                                      }}
                                    >
                                      Missing in target
                                    </span>
                                  )}
                                  {r.status === 'MISSING_IN_SOURCE' && (
                                    <span className="pill pill-warn">Missing in source</span>
                                  )}
                                  {r.status === 'MODIFIED' && (
                                    <span
                                      className="pill"
                                      style={{
                                        background: 'rgba(245, 158, 11, 0.2)',
                                        color: '#fbbf24',
                                        borderColor: 'transparent',
                                      }}
                                    >
                                      Modified / access
                                    </span>
                                  )}
                                  {r.status === 'IDENTICAL' && (
                                    <span className="pill" style={{ opacity: 0.6 }}>
                                      Equal
                                    </span>
                                  )}
                                </td>
                                <td className="mono" style={{ fontWeight: 600 }}>
                                  {r.name}
                                </td>
                                <td>{r.sourceVal || '—'}</td>
                                <td>{r.targetVal || '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ) : selectedItem ? (
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '20px',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <h2 style={{ fontSize: '20px', wordBreak: 'break-all', margin: 0 }}>
                      {selectedItem.namespace ? `${selectedItem.namespace}__` : ''}
                      {selectedItem.name}
                    </h2>
                    {selectedItem.label && (
                      <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>
                        {selectedItem.label}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {sobjectDescribe && (
                      <button className="btn btn-sm btn-primary" onClick={handleBuildQuery}>
                        Build SOQL ({selectedFields.size}) <Icon name="arrowRight" size={12} />
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => openInSalesforce(selectedItem)}
                    >
                      Open in Salesforce <Icon name="external" size={12} />
                    </button>
                  </div>
                </div>

                <UsedBy org={org} item={selectedItem} />

                {loadingDescribe ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                    Loading SObject field describe...
                  </div>
                ) : sobjectDescribe ? (
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input
                          type="text"
                          placeholder="Filter fields..."
                          value={fieldFilter}
                          onChange={e => setFieldFilter(e.target.value)}
                          style={{
                            padding: '4px 8px',
                            fontSize: '12px',
                            borderRadius: '4px',
                            border: '1px solid var(--border)',
                            width: '200px',
                          }}
                        />
                        <button className="btn btn-sm btn-ghost" onClick={toggleAllFields}>
                          {selectedFields.size === sobjectDescribe.fields.length
                            ? 'Deselect all'
                            : 'Select all'}
                        </button>
                        <button
                          className="btn btn-sm btn-ghost"
                          onClick={() => {
                            if (!sobjectDescribe?.fields) return;
                            const fieldsList = sobjectDescribe.fields.map(f => ({
                              Name: f.name,
                              Label: f.label,
                              Type: f.type,
                              Length: f.length,
                              Calculated: f.calculated,
                              Nillable: f.nillable,
                              Custom: f.custom,
                              PicklistValues: f.picklistValues
                                ? f.picklistValues.map(p => p.value).join('; ')
                                : '',
                            }));
                            exportUtils.downloadCsv(
                              fieldsList,
                              `${sobjectDescribe.name}_Data_Dictionary.csv`
                            );
                            toast('Exported Data Dictionary', 'success');
                          }}
                        >
                          ⬇ Export Dictionary (CSV)
                        </button>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>
                        {sobjectDescribe.fields.length} Fields
                      </span>
                    </div>

                    <div
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        overflow: 'hidden',
                      }}
                    >
                      <table className="results-table" style={{ width: '100%', fontSize: '12px' }}>
                        <thead>
                          <tr>
                            <th style={{ width: '30px' }}>Select</th>
                            <th>Field Label</th>
                            <th>API Name</th>
                            <th>Type</th>
                            <th>Properties</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sobjectDescribe.fields
                            .filter(
                              f =>
                                !fieldFilter ||
                                f.name.toLowerCase().includes(fieldFilter.toLowerCase()) ||
                                f.label.toLowerCase().includes(fieldFilter.toLowerCase())
                            )
                            .map(f => (
                              <tr
                                key={f.name}
                                onClick={() => toggleFieldSelect(f.name)}
                                style={{ cursor: 'pointer' }}
                              >
                                <td onClick={e => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    checked={selectedFields.has(f.name)}
                                    onChange={() => toggleFieldSelect(f.name)}
                                  />
                                </td>
                                <td style={{ fontWeight: 500 }}>{f.label}</td>
                                <td className="mono" style={{ color: 'var(--accent)' }}>
                                  {f.name}
                                </td>
                                <td>
                                  {f.type}
                                  {f.length ? `(${f.length})` : ''}
                                </td>
                                <td style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                                  {!f.nillable && (
                                    <span className="pill pill-warn" style={{ marginRight: '4px' }}>
                                      Required
                                    </span>
                                  )}
                                  {f.custom && (
                                    <span className="pill" style={{ marginRight: '4px' }}>
                                      Custom
                                    </span>
                                  )}
                                  {f.unique && (
                                    <span className="pill" style={{ marginRight: '4px' }}>
                                      Unique
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '120px 1fr',
                      gap: '12px 16px',
                      fontSize: '13.5px',
                    }}
                  >
                    <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>API Name</div>
                    <div className="mono">{selectedItem.name}</div>

                    <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>ID</div>
                    <div className="mono">{selectedItem.id}</div>

                    {selectedItem.namespace && (
                      <>
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Namespace</div>
                        <div>{selectedItem.namespace}</div>
                      </>
                    )}

                    {selectedItem.parent && (
                      <>
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>
                          Parent / Entity
                        </div>
                        <div>{selectedItem.parent}</div>
                      </>
                    )}

                    {selectedItem.createdDate && (
                      <>
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Created</div>
                        <div>{new Date(selectedItem.createdDate).toLocaleString()}</div>
                      </>
                    )}

                    {selectedItem.lastModifiedDate && (
                      <>
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>
                          Last Modified
                        </div>
                        <div>{new Date(selectedItem.lastModifiedDate).toLocaleString()}</div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {deployOpen && (
        <DeployDialog
          manifest={manifest}
          sourceOrg={org}
          orgs={allOrgs}
          onClose={() => setDeployOpen(false)}
        />
      )}
    </>
  );
}
