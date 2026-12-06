// Metadata explorer: browse types and components, build package.xml, inspect objects,
// compare two orgs, and deploy. Panes live in metadata/; diff and manifest logic in
// lib/metadataDiff.js.
import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import { buildPackageXml } from '../../lib/metadataApi.js';
import {
  diffSObjectFields,
  diffPermissions,
  diffComponents,
  filterDiffResults,
  addDeltaToManifest,
  toggleManifestMember,
  toggleManifestAll,
  manifestSize,
} from '../../lib/metadataDiff.js';
import { DeployDialog } from './metadata/DeployDialog.jsx';
import { TypeList } from './metadata/TypeList.jsx';
import { ItemList } from './metadata/ItemList.jsx';
import { ManifestView } from './metadata/ManifestView.jsx';
import { DiffView } from './metadata/DiffView.jsx';
import { ObjectDetails } from './metadata/ObjectDetails.jsx';
import { setPendingQuery } from './QueryPanel.jsx';
import { localCache } from './query/shared.js';
import { getDescribe } from '../../lib/describeCache.js';

const OBJ_PERMS =
  'SELECT Parent.Name, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions LIMIT 1000';
const FIELD_PERMS =
  'SELECT Parent.Name, SobjectType, Field, PermissionsRead, PermissionsEdit FROM FieldPermissions LIMIT 1000';

export function MetadataPanel({ param } = {}) {
  const { toast, navigate, getActiveOrg } = useApp();
  const [org, setOrg] = useState(null);
  const [apiVer, setApiVer] = useState('v66.0');
  const [deployOpen, setDeployOpen] = useState(false);
  useEffect(() => {
    if (org) sfClient.apiVersion(org).then(setApiVer);
  }, [org]);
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
  // #/metadata/view:diff (or view:manifest) opens that tab, e.g. from the release checklist.
  const viewParam = /^view:(manifest|diff)$/.exec(param || '')?.[1];
  const [viewMode, setViewMode] = useState(viewParam || 'manifest'); // 'manifest', 'details', 'diff'

  // Detail
  const [selectedItem, setSelectedItem] = useState(null);

  // SObject Field Describe & SOQL Generator State
  const [sobjectDescribe, setSobjectDescribe] = useState(null);
  const [loadingDescribe, setLoadingDescribe] = useState(false);
  const [selectedFields, setSelectedFields] = useState(new Set());
  const [fieldFilter, setFieldFilter] = useState('');
  const [describeFetchedAt, setDescribeFetchedAt] = useState(null);
  const [refreshingDescribe, setRefreshingDescribe] = useState(false);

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
        const { data: desc, fetchedAt } = await getDescribe(org, item.name);
        setDescribeFetchedAt(fetchedAt);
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
    if (!org || !param || viewParam) return;
    if (selectedType?.type !== 'CustomObject') {
      const t = sfClient.METADATA_TYPES.find(x => x.type === 'CustomObject');
      if (t) handleSelectType(t);
      return;
    }
    const item = items.find(x => x.name.toLowerCase() === param.toLowerCase());
    if (item && selectedItem?.name !== item.name) handleSelectItem(item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org, param, selectedType, items]);

  /** Fetch the object's describe again (new fields, picklist values) and update the cache. */
  const refreshDescribe = async () => {
    if (!selectedItem) return;
    setRefreshingDescribe(true);
    try {
      const { data, fetchedAt } = await getDescribe(org, selectedItem.name, { force: true });
      delete localCache.sobjects[selectedItem.name]; // Query autocomplete picks up the new one
      setSobjectDescribe(data);
      setDescribeFetchedAt(fetchedAt);
      toast(`Refreshed ${selectedItem.name}: ${data.fields?.length || 0} fields.`, 'success');
    } catch (e) {
      toast(`Couldn't refresh: ${e.message}`, 'error');
    } finally {
      setRefreshingDescribe(false);
    }
  };

  const toggleManifestItem = (type, member) => {
    setManifest(
      toggleManifestMember(
        manifest,
        type,
        member,
        items.map(i => i.name)
      )
    );
    setViewMode('manifest');
  };

  const toggleAllVisible = () => {
    if (!selectedType) return;
    setManifest(
      toggleManifestAll(
        manifest,
        selectedType.type,
        filteredItems.map(i => i.name),
        {
          filtered: !!itemSearch,
        }
      )
    );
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

  // Cross-org diff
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
    const records = p => p.then(r => r.records || []).catch(() => []);
    try {
      if (diffMode === 'sobject') {
        const objName = diffSObject.trim() || 'Account';
        const [descA, descB] = await Promise.all([
          sfClient.describeSObject(sourceOrg, objName).catch(() => null),
          sfClient.describeSObject(targetOrg, objName).catch(() => null),
        ]);
        if (!descA && !descB)
          throw new Error(`Could not fetch SObject '${objName}' from either org.`);
        setDiffResults(diffSObjectFields(descA, descB));
      } else if (diffMode === 'permissions') {
        const permSetFilter = diffPermSetFilter.trim();
        const qPerm = permSetFilter
          ? `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false AND Name = '${permSetFilter}'`
          : `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false LIMIT 100`;
        const [permA, permB, objPermA, objPermB, fieldPermA, fieldPermB] = await Promise.all([
          records(sfClient.query(sourceOrg, qPerm)),
          records(sfClient.query(targetOrg, qPerm)),
          records(sfClient.query(sourceOrg, OBJ_PERMS)),
          records(sfClient.query(targetOrg, OBJ_PERMS)),
          records(sfClient.query(sourceOrg, FIELD_PERMS)),
          records(sfClient.query(targetOrg, FIELD_PERMS)),
        ]);
        setDiffResults(
          diffPermissions({ permA, permB, objPermA, objPermB, fieldPermA, fieldPermB })
        );
      } else {
        const typeDef =
          sfClient.METADATA_TYPES.find(t => t.type === diffMetadataType) ||
          sfClient.METADATA_TYPES[0];
        const [itemsA, itemsB] = await Promise.all([
          sfClient.listMetadataItems(sourceOrg, typeDef).catch(() => []),
          sfClient.listMetadataItems(targetOrg, typeDef).catch(() => []),
        ]);
        setDiffResults(diffComponents(itemsA, itemsB, typeDef.type));
      }
    } catch (e) {
      toast(`Diff failed: ${e.message}`, 'error');
    } finally {
      setLoadingDiff(false);
    }
  };

  const handleGenerateDeltaManifest = () => {
    if (!diffResults) return;
    const { manifest: next, added } = addDeltaToManifest(manifest, diffResults, diffMode, {
      sobject: diffSObject,
      metadataType: diffMetadataType,
    });
    if (!added) {
      toast('No missing or modified components found to add to manifest.', 'info');
      return;
    }
    setManifest(next);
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

  const totalSelected = manifestSize(manifest);
  const filteredDiffResults = filterDiffResults(diffResults, diffFilter);

  const m = {
    toast,
    navigate,
    org,
    apiVer,
    setDeployOpen,
    allOrgs,
    selectedType,
    typeSearch,
    setTypeSearch,
    items,
    itemSearch,
    setItemSearch,
    loadingItems,
    errorItems,
    manifest,
    setViewMode,
    selectedItem,
    sobjectDescribe,
    loadingDescribe,
    selectedFields,
    setSelectedFields,
    fieldFilter,
    setFieldFilter,
    diffSourceOrgId,
    setDiffSourceOrgId,
    diffTargetOrgId,
    setDiffTargetOrgId,
    diffMode,
    setDiffMode,
    diffSObject,
    setDiffSObject,
    diffMetadataType,
    setDiffMetadataType,
    diffPermSetFilter,
    setDiffPermSetFilter,
    diffResults,
    setDiffResults,
    loadingDiff,
    diffFilter,
    setDiffFilter,
    handleSelectType,
    handleSelectItem,
    toggleManifestItem,
    toggleAllVisible,
    clearManifest,
    generatePackageXml,
    copyManifest,
    downloadManifest,
    openInSalesforce,
    toggleFieldSelect,
    toggleAllFields,
    handleBuildQuery,
    describeFetchedAt,
    refreshingDescribe,
    refreshDescribe,
    runCrossOrgDiff,
    handleGenerateDeltaManifest,
    filteredTypes,
    groupedTypes,
    filteredItems,
    totalSelected,
    filteredDiffResults,
  };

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
        <TypeList m={m} />
        <ItemList m={m} />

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
              <ManifestView m={m} />
            ) : viewMode === 'diff' ? (
              <DiffView m={m} />
            ) : selectedItem ? (
              <ObjectDetails m={m} />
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
