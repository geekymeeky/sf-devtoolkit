import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from "../../lib/storage.js";
import * as sfClient from "../../lib/sfClient.js";
import { setPendingQuery } from "./QueryPanel.jsx";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function MetadataPanel() {
  const { toast, getActiveOrg } = useApp();
  const [org, setOrg] = useState(null);
  
  // Pane 1: Types
  const [selectedType, setSelectedType] = useState(null);
  const [typeSearch, setTypeSearch] = useState("");
  
  // Pane 2: Items
  const [items, setItems] = useState([]);
  const [itemSearch, setItemSearch] = useState("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [errorItems, setErrorItems] = useState(null);
  
  // Selection / Manifest
  // manifest is a Map of typeName -> Set of itemNames
  const [manifest, setManifest] = useState(new Map());
  const [viewMode, setViewMode] = useState("manifest"); // 'manifest' or 'details'
  
  // Detail
  const [selectedItem, setSelectedItem] = useState(null);

  useEffect(() => {
    const init = async () => {
      const active = await getActiveOrg();
      setOrg(active);
    };
    init();
  }, []);

  const handleSelectType = async (typeDef, forceRefresh = false) => {
    setSelectedType(typeDef);
    setItems([]);
    setLoadingItems(true);
    setErrorItems(null);
    setItemSearch("");
    setSelectedItem(null);
    setViewMode("manifest");

    try {
      // Basic caching in memory/session could be added here, but Tooling API is usually fast.
      const fetched = await sfClient.listMetadataItems(org, typeDef);
      setItems(fetched.sort((a,b) => (a.name||"").localeCompare(b.name||"")));
    } catch (e) {
      setErrorItems(e.message);
    }
    setLoadingItems(false);
  };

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
    setViewMode("manifest");
  };

  const toggleAllVisible = () => {
    if (!selectedType) return;
    const typeName = selectedType.type;
    const newManifest = new Map(manifest);
    if (!newManifest.has(typeName)) newManifest.set(typeName, new Set());
    
    const set = newManifest.get(typeName);
    const visibleNames = filteredItems.map(i => i.name);
    
    const allSelected = set.has('*') || (filteredItems.length > 0 && visibleNames.every(n => set.has(n)));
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
    setViewMode("manifest");
  };

  const clearManifest = () => setManifest(new Map());

  const generatePackageXml = () => {
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n`;
    const sortedTypes = Array.from(manifest.keys()).sort();
    
    for (const t of sortedTypes) {
      xml += `    <types>\n`;
      const set = manifest.get(t);
      if (set.has('*')) {
        xml += `        <members>*</members>\n`;
      } else {
        const members = Array.from(set).sort();
        for (const m of members) {
          xml += `        <members>${m}</members>\n`;
        }
      }
      xml += `        <name>${t}</name>\n    </types>\n`;
    }
    xml += `    <version>66.0</version>\n</Package>`;
    return xml;
  };

  const copyManifest = async () => {
    await navigator.clipboard.writeText(generatePackageXml());
    toast("Copied package.xml to clipboard", "success");
  };

  const downloadManifest = () => {
    const blob = new Blob([generatePackageXml()], { type: "text/xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = "package.xml";
    a.click();
    URL.revokeObjectURL(url);
  };

  const openInSalesforce = (item) => {
    if (!org || !org.instanceUrl) return;
    let url;
    if (item.id && /^[a-zA-Z0-9]{15,18}$/.test(item.id)) {
      url = `${org.instanceUrl}/${item.id}`;
    } else {
      url = `${org.instanceUrl}/lightning/setup/ObjectManager/${item.name}/Details/view`;
    }
    window.open(url, '_blank');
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
  const filteredTypes = sfClient.METADATA_TYPES.filter(t => 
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
    return (i.name||"").toLowerCase().includes(s) || (i.label||"").toLowerCase().includes(s);
  });

  const totalSelected = Array.from(manifest.values()).reduce((acc, set) => acc + set.size, 0);

  return (
    <>
      <div className="panel-header" style={{ paddingBottom: '16px' }}>
        <div>
          <h1 className="panel-title">Metadata Explorer</h1>
          <div className="panel-subtitle">Explore Tooling API & Objects for <strong style={{color:'var(--text)'}}>{org.label}</strong> to build manifests.</div>
        </div>
      </div>

      <div style={{ display: 'flex', height: 'calc(100vh - 140px)', gap: '16px', overflow: 'hidden' }}>
        
        {/* PANE 1: Categories */}
        <div style={{ width: '260px', display: 'flex', flexDirection: 'column', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', overflow: 'hidden', flexShrink: 0 }}>
          <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
            <input placeholder="Filter types..." value={typeSearch} onChange={e => setTypeSearch(e.target.value)} style={{ width: '100%' }} />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
            {Object.keys(groupedTypes).map(group => (
              <div key={group} style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px', paddingLeft: '8px' }}>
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
        <div style={{ width: '320px', display: 'flex', flexDirection: 'column', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', overflow: 'hidden', flexShrink: 0 }}>
          {selectedType ? (
            <>
              <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
                <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '8px' }}>{selectedType.label}</div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input placeholder="Search items..." value={itemSearch} onChange={e => setItemSearch(e.target.value)} style={{ flex: 1 }} />
                  <button className="btn btn-sm btn-ghost" onClick={() => handleSelectType(selectedType, true)} title="Refresh">↻</button>
                </div>
              </div>
              
              <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-soft)', background: 'var(--surface-solid)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input 
                    type="checkbox" 
                    onChange={toggleAllVisible}
                    checked={filteredItems.length > 0 && (manifest.get(selectedType.type)?.has('*') || filteredItems.every(i => manifest.get(selectedType.type)?.has(i.name)))}
                  />
                  Select all visible
                </label>
                <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{filteredItems.length} items</span>
              </div>

              <div style={{ flex: 1, overflowY: 'auto' }}>
                {loadingItems ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>Fetching from org...</div>
                ) : errorItems ? (
                  <div style={{ padding: '24px', color: 'var(--danger)' }}>{errorItems}</div>
                ) : filteredItems.length === 0 ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>No items found.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {filteredItems.map(item => {
                      const isSelected = manifest.get(selectedType.type)?.has('*') || manifest.get(selectedType.type)?.has(item.name);
                      return (
                        <div 
                          key={item.id} 
                          style={{ 
                            display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 12px', 
                            borderBottom: '1px solid var(--border-soft)',
                            background: selectedItem?.id === item.id ? 'var(--bg)' : 'transparent',
                            cursor: 'pointer'
                          }}
                          onClick={() => { setSelectedItem(item); setViewMode("details"); }}
                        >
                          <input 
                            type="checkbox" 
                            checked={!!isSelected}
                            onChange={(e) => { e.stopPropagation(); toggleManifestItem(selectedType.type, item.name); }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.namespace ? `${item.namespace}__` : ''}{item.name}
                            </div>
                            {item.label && <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{item.label}</div>}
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

        {/* PANE 3: Context / Manifest */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--surface)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', overflow: 'hidden' }}>
          
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
            <button 
              className={`tab-btn ${viewMode === 'manifest' ? 'active' : ''}`} 
              style={{ flex: 1, padding: '12px', border: 'none', background: viewMode === 'manifest' ? 'var(--surface)' : 'transparent', borderBottom: viewMode === 'manifest' ? '2px solid var(--accent)' : '2px solid transparent', cursor: 'pointer', fontWeight: 600 }}
              onClick={() => setViewMode('manifest')}
            >
              Package.xml ({totalSelected})
            </button>
            <button 
              className={`tab-btn ${viewMode === 'details' ? 'active' : ''}`} 
              style={{ flex: 1, padding: '12px', border: 'none', background: viewMode === 'details' ? 'var(--surface)' : 'transparent', borderBottom: viewMode === 'details' ? '2px solid var(--accent)' : '2px solid transparent', cursor: 'pointer', fontWeight: 600 }}
              onClick={() => setViewMode('details')}
              disabled={!selectedItem}
            >
              Item Details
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
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginBottom: '16px' }}>
                    <button className="btn btn-sm btn-ghost" onClick={clearManifest}>Clear all</button>
                    <button className="btn btn-sm btn-ghost" onClick={copyManifest}>Copy</button>
                    <button className="btn btn-sm btn-primary" onClick={downloadManifest}>Download</button>
                  </div>
                  <pre style={{ flex: 1, background: 'var(--surface-raised)', color: 'var(--text)', padding: '16px', borderRadius: '8px', overflow: 'auto', fontSize: '13px', lineHeight: 1.4, border: '1px solid var(--border-soft)' }}>
                    <code>{generatePackageXml()}</code>
                  </pre>
                </div>
              )
            ) : (
              selectedItem ? (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
                    <h2 style={{ fontSize: '20px', wordBreak: 'break-all', margin: 0 }}>{selectedItem.namespace ? `${selectedItem.namespace}__` : ''}{selectedItem.name}</h2>
                    <button className="btn btn-sm btn-primary" onClick={() => openInSalesforce(selectedItem)}>Open in Salesforce</button>
                  </div>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '12px 16px', fontSize: '13.5px' }}>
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
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Parent / Entity</div>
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
                        <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Last Modified</div>
                        <div>{new Date(selectedItem.lastModifiedDate).toLocaleString()}</div>
                      </>
                    )}
                  </div>
                </div>
              ) : null
            )}
          </div>

        </div>
      </div>
    </>
  );
}
