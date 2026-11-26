// Step 3: map source columns, constants and formulas to Salesforce fields.
import React, { useState } from 'react';
import { Icon } from '../../icons.jsx';
import { evaluateRowFormula, evaluateMapping as evalMapping } from '../../../lib/importMapping.js';
import { STEP_SETUP } from './useBulkImport.js';

export function MapStep({ imp }) {
  const {
    toast,
    setStep,
    fileHeaders,
    fileData,
    selectedObject,
    operation,
    objectFields,
    mapping,
    setMapping,
    customSourceFields,
    setCustomSourceFields,
    savedMappings,
    saveMappingTemplate,
    handleMapChange,
    insertFormulaVar,
    handleExecute,
  } = imp;
  // Previews for the first row.
  const ctx = { headers: fileHeaders, customFields: customSourceFields };
  const evaluateFormula = (formula, row) => evaluateRowFormula(formula, row, ctx);
  const evaluateMapping = (config, row) => evalMapping(config, row, ctx);

  // Interactive UI state
  const [hoveredCsv, setHoveredCsv] = useState(null);
  const [hoveredSfField, setHoveredSfField] = useState(null);
  const [draggedCsv, setDraggedCsv] = useState(null);
  const [dragOverField, setDragOverField] = useState(null);

  // Custom source field form (the fields themselves live in useBulkImport)
  const [showCustomFieldForm, setShowCustomFieldForm] = useState(false);
  const [newCustomName, setNewCustomName] = useState('');
  const [newCustomFormula, setNewCustomFormula] = useState('');

  // Autocomplete state
  const [acAnchor, setAcAnchor] = useState(null); // { field, prefix }
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [mappingName, setMappingName] = useState('');

  const handleSaveMapping = () => {
    if (!mappingName.trim()) {
      toast('Enter a name for this mapping template', 'error');
      return;
    }
    saveMappingTemplate(mappingName);
    setMappingName('');
    toast('Mapping template saved!', 'success');
  };

  const handleLoadMapping = e => {
    const val = e.target.value;
    if (!val) return;
    const match = savedMappings.find(m => m.name === val);
    if (match) {
      if (match.object !== selectedObject) {
        toast(`Warning: This template was saved for ${match.object}`, 'warn');
      }
      setMapping(match.mapping);
      toast('Mapping applied', 'success');
    }
  };

  // Drag and Drop Handlers
  const handleDragStart = (e, header) => {
    e.dataTransfer.setData('text/plain', header);
    setDraggedCsv(header);
  };

  const handleDragOver = (e, sfField) => {
    e.preventDefault(); // Necessary to allow dropping
    if (dragOverField !== sfField) setDragOverField(sfField);
  };

  const handleDragLeave = e => {
    setDragOverField(null);
  };

  const handleDrop = (e, sfField) => {
    e.preventDefault();
    setDragOverField(null);
    setDraggedCsv(null);
    const csvHeader = e.dataTransfer.getData('text/plain');
    if (!csvHeader) return;

    const currentConfig = mapping[sfField] || { type: 'column', value: '' };

    if (currentConfig.type === 'formula') {
      // Append to formula
      insertFormulaVar(sfField, csvHeader);
    } else {
      // Switch to column mode and map it
      handleMapChange(sfField, 'type', 'column');
      handleMapChange(sfField, 'value', csvHeader);
    }
  };

  const isCsvMapped = header => {
    return Object.values(mapping).some(
      m =>
        (m.type === 'column' && m.value === header) ||
        (m.type === 'formula' && m.value?.includes(`\${${header}}`))
    );
  };

  const doesSfUseCsv = (sfField, header) => {
    const config = mapping[sfField];
    if (!config) return false;
    return (
      (config.type === 'column' && config.value === header) ||
      (config.type === 'formula' && config.value?.includes(`\${${header}}`))
    );
  };

  const handleAddCustomField = () => {
    if (!newCustomName.trim() || !newCustomFormula.trim()) {
      toast('Please provide a name and formula.', 'error');
      return;
    }
    if (
      fileHeaders.includes(newCustomName) ||
      customSourceFields.find(c => c.name === newCustomName)
    ) {
      toast('Name already in use.', 'error');
      return;
    }
    setCustomSourceFields([
      ...customSourceFields,
      { name: newCustomName, formula: newCustomFormula },
    ]);
    setNewCustomName('');
    setNewCustomFormula('');
    setShowCustomFieldForm(false);
  };

  const handleDeleteCustomField = (e, name) => {
    e.stopPropagation();
    setCustomSourceFields(customSourceFields.filter(c => c.name !== name));
  };

  // Autocomplete UI Handlers
  const handleTextareaChange = (e, fieldId, setterCallback) => {
    const val = e.target.value;
    setterCallback(val);

    const cursor = e.target.selectionStart;
    const textBefore = val.substring(0, cursor);
    const match = textBefore.match(/\$\{([^}]*)$/);

    if (match) {
      setAcAnchor(prev => {
        // preserve selected index if still matching same prefix length roughly, else 0
        const newIdx = prev?.field === fieldId ? prev.selectedIndex : 0;
        return { field: fieldId, prefix: match[1].toLowerCase(), cursor, selectedIndex: newIdx };
      });
    } else {
      if (acAnchor?.field === fieldId) setAcAnchor(null);
    }
  };

  const handleKeyDown = (e, fieldId, currentValue, setterCallback) => {
    if (acAnchor?.field === fieldId) {
      const allSourceFields = [...fileHeaders, ...customSourceFields.map(f => f.name)];
      const filtered = allSourceFields.filter(h => h.toLowerCase().includes(acAnchor.prefix));

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcAnchor(prev => ({
          ...prev,
          selectedIndex: (prev.selectedIndex + 1) % filtered.length,
        }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcAnchor(prev => ({
          ...prev,
          selectedIndex: (prev.selectedIndex - 1 + filtered.length) % filtered.length,
        }));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filtered[acAnchor.selectedIndex]) {
          insertAutoComplete(
            fieldId,
            filtered[acAnchor.selectedIndex],
            currentValue,
            setterCallback,
            acAnchor.cursor
          );
        }
      } else if (e.key === 'Escape') {
        setAcAnchor(null);
      }
    }
  };

  const insertAutoComplete = (fieldId, colName, currentValue, setterCallback, cursorPosition) => {
    const val = currentValue || '';
    const before = val.substring(0, cursorPosition);
    const after = val.substring(cursorPosition);

    // Replace the trailing ${... in the `before` string
    const newBefore = before.replace(/\$\{([^}]*)$/, `\${${colName}}`);

    setterCallback(newBefore + after);
    setAcAnchor(null);
  };

  const allSourceFields = [...fileHeaders, ...customSourceFields.map(f => f.name)];

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>Define Data Mappings</h3>
          <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>
            Drag columns to map them, inject constants, or build formulas.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {savedMappings.length > 0 && (
            <select
              className="input"
              onChange={handleLoadMapping}
              style={{ fontSize: '12px', padding: '4px 8px' }}
            >
              <option value="">Load Template...</option>
              {savedMappings.map(m => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
          <div style={{ display: 'flex', gap: '4px' }}>
            <input
              type="text"
              className="input"
              placeholder="Template Name"
              value={mappingName}
              onChange={e => setMappingName(e.target.value)}
              style={{ fontSize: '12px', padding: '4px 8px', width: '120px' }}
            />
            <button
              className="btn btn-ghost"
              onClick={handleSaveMapping}
              style={{ fontSize: '12px', padding: '4px 8px' }}
            >
              Save
            </button>
          </div>
        </div>
      </div>

      <div className="mapping-split-pane">
        {/* LEFT PANE: Draggable Chips */}
        <div style={{ width: '250px', flexShrink: 0 }}>
          <div
            style={{
              position: 'sticky',
              top: '20px',
              maxHeight: 'calc(100vh - 200px)',
              overflowY: 'auto',
            }}
          >
            <div
              className="csv-chips-sidebar"
              style={{
                width: '100%',
                position: 'static',
                maxHeight: 'none',
                overflowY: 'visible',
                top: 'auto',
              }}
            >
              <h4 style={{ margin: '0 0 16px 0', fontSize: '14px' }}>Source Columns</h4>
              {allSourceFields.map(h => {
                const isCustom = customSourceFields.some(c => c.name === h);
                const mapped = isCsvMapped(h);
                const glowing = hoveredSfField && doesSfUseCsv(hoveredSfField, h);

                let sample = '';
                if (isCustom) {
                  const customObj = customSourceFields.find(c => c.name === h);
                  sample = evaluateFormula(customObj.formula, fileData[0] || []);
                } else {
                  sample = fileData[0]?.[fileHeaders.indexOf(h)] || '';
                }

                return (
                  <div
                    key={h}
                    className={`csv-chip ${mapped ? 'is-mapped' : ''} ${glowing ? 'glow' : ''}`}
                    draggable
                    onDragStart={e => handleDragStart(e, h)}
                    onDragEnd={() => setDraggedCsv(null)}
                    onMouseEnter={() => setHoveredCsv(h)}
                    onMouseLeave={() => setHoveredCsv(null)}
                    title={`Sample: ${sample}`}
                    style={{ borderStyle: isCustom ? 'dashed' : 'solid' }}
                  >
                    <div
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '140px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      {isCustom && (
                        <span
                          style={{
                            fontSize: '10px',
                            background: 'var(--brand)',
                            color: 'white',
                            padding: '1px 4px',
                            borderRadius: '4px',
                          }}
                        >
                          ƒ
                        </span>
                      )}
                      {h}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      {mapped && (
                        <span style={{ color: 'var(--success)', fontSize: '14px' }}>✓</span>
                      )}
                      {isCustom && (
                        <button
                          className="btn btn-ghost"
                          style={{
                            padding: '2px',
                            fontSize: '10px',
                            color: 'var(--danger)',
                            height: '20px',
                            width: '20px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          onClick={e => handleDeleteCustomField(e, h)}
                          title="Delete custom field"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <div
                style={{
                  marginTop: '20px',
                  borderTop: '1px solid var(--border)',
                  paddingTop: '16px',
                }}
              >
                {!showCustomFieldForm ? (
                  <button
                    className="btn btn-ghost"
                    style={{ width: '100%', fontSize: '12px' }}
                    onClick={() => setShowCustomFieldForm(true)}
                  >
                    <Icon name="plus" size={14} /> Add formula field
                  </button>
                ) : (
                  <div
                    style={{
                      background: 'var(--bg-elevated)',
                      padding: '12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <input
                      type="text"
                      className="input"
                      placeholder="Field Name"
                      value={newCustomName}
                      onChange={e => setNewCustomName(e.target.value)}
                      style={{ width: '100%', marginBottom: '8px', fontSize: '12px' }}
                    />
                    <div style={{ position: 'relative' }}>
                      <textarea
                        className="input"
                        placeholder="Formula (e.g. ${FirstName} ${LastName})"
                        value={newCustomFormula}
                        onChange={e => handleTextareaChange(e, 'custom_field', setNewCustomFormula)}
                        onKeyDown={e =>
                          handleKeyDown(e, 'custom_field', newCustomFormula, setNewCustomFormula)
                        }
                        onBlur={() => setTimeout(() => setAcAnchor(null), 150)}
                        style={{
                          width: '100%',
                          minHeight: '50px',
                          marginBottom: '8px',
                          fontSize: '12px',
                        }}
                      />
                      {acAnchor?.field === 'custom_field' &&
                        (() => {
                          const filtered = allSourceFields.filter(h =>
                            h.toLowerCase().includes(acAnchor.prefix)
                          );
                          return (
                            <div
                              style={{
                                position: 'absolute',
                                top: '52px',
                                left: 0,
                                background: 'var(--bg-elevated)',
                                border: '1px solid var(--brand)',
                                borderRadius: '4px',
                                zIndex: 100,
                                maxHeight: '150px',
                                overflowY: 'auto',
                                width: '100%',
                                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                              }}
                            >
                              {filtered.map((h, i) => (
                                <div
                                  key={h}
                                  style={{
                                    padding: '6px 10px',
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    background:
                                      acAnchor.selectedIndex === i ? 'var(--brand)' : 'transparent',
                                    color: acAnchor.selectedIndex === i ? 'white' : 'var(--text)',
                                  }}
                                  onMouseDown={e => {
                                    e.preventDefault();
                                    insertAutoComplete(
                                      'custom_field',
                                      h,
                                      newCustomFormula,
                                      setNewCustomFormula,
                                      acAnchor.cursor
                                    );
                                  }}
                                >
                                  {h}
                                </div>
                              ))}
                              {filtered.length === 0 && (
                                <div
                                  style={{
                                    padding: '6px 10px',
                                    fontSize: '12px',
                                    color: 'var(--text-faint)',
                                  }}
                                >
                                  No matching columns
                                </div>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        className="btn btn-primary"
                        style={{ flex: 1, padding: '4px', fontSize: '12px' }}
                        onClick={handleAddCustomField}
                      >
                        Add
                      </button>
                      <button
                        className="btn btn-ghost"
                        style={{ flex: 1, padding: '4px', fontSize: '12px' }}
                        onClick={() => setShowCustomFieldForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: Drop Zones */}
        <div
          style={{
            flex: 1,
            border: '1px solid var(--border)',
            borderRadius: '8px',
            overflow: 'hidden',
            background: 'var(--bg-card)',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr
                style={{
                  background: 'var(--bg-elevated)',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <th style={{ padding: '12px 16px', width: '25%' }}>Target Salesforce Field</th>
                <th style={{ padding: '12px 16px', width: '25%' }}>Mapping Type</th>
                <th style={{ padding: '12px 16px', width: '30%' }}>Source / Value</th>
                <th style={{ padding: '12px 16px', width: '20%' }}>Live Preview</th>
              </tr>
            </thead>
            <tbody>
              {objectFields
                .filter(f => {
                  if (['delete', 'hardDelete'].includes(operation)) return f.name === 'Id';
                  return (
                    (f.createable || (operation === 'update' && f.name === 'Id')) &&
                    (showOptionalFields ||
                      (!f.nillable && !f.defaultedOnCreate) ||
                      mapping[f.name]?.value)
                  );
                })
                .map((f, idx) => {
                  const isRequired = ['delete', 'hardDelete'].includes(operation)
                    ? f.name === 'Id'
                    : (!f.nillable && !f.defaultedOnCreate && f.createable) ||
                      (operation === 'update' && f.name === 'Id');
                  const mapConfig = mapping[f.name] || { type: 'column', value: '' };
                  const hasValue = !!mapConfig.value;
                  const previewValue = evaluateMapping(mapConfig, fileData[0] || []);

                  const isDragOver = dragOverField === f.name;
                  const isGlowing = hoveredCsv && doesSfUseCsv(f.name, hoveredCsv);

                  return (
                    <tr
                      key={f.name}
                      className={`sf-field-row ${isDragOver ? 'drag-over' : ''} ${isGlowing ? 'glow' : ''}`}
                      onDragOver={e => handleDragOver(e, f.name)}
                      onDragLeave={handleDragLeave}
                      onDrop={e => handleDrop(e, f.name)}
                      onMouseEnter={() => setHoveredSfField(f.name)}
                      onMouseLeave={() => setHoveredSfField(null)}
                      style={{
                        borderBottom: '1px solid var(--border-soft)',
                        background: isRequired && !hasValue ? 'rgba(239, 68, 68, 0.05)' : '',
                      }}
                    >
                      <td style={{ padding: '12px 16px' }}>
                        <div
                          style={{
                            fontWeight: 'bold',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {f.label}
                          {isRequired && (
                            <span
                              style={{ color: 'var(--danger)', fontSize: '16px' }}
                              title="Required Field"
                            >
                              *
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                          {f.name} · {f.type}
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <select
                          className="input"
                          value={mapConfig.type}
                          onChange={e => handleMapChange(f.name, 'type', e.target.value)}
                          style={{ width: '100%', fontSize: '13px' }}
                        >
                          <option value="column">CSV column</option>
                          <option value="constant">Constant value</option>
                          <option value="formula">Formula</option>
                        </select>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        {mapConfig.type === 'column' && (
                          <select
                            className="input"
                            value={mapConfig.value}
                            onChange={e => handleMapChange(f.name, 'value', e.target.value)}
                            style={{
                              width: '100%',
                              borderColor: isDragOver ? 'var(--brand)' : '',
                            }}
                          >
                            <option value="">-- Drop Column Here --</option>
                            {allSourceFields.map(h => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        )}

                        {mapConfig.type === 'constant' && (
                          <input
                            type="text"
                            className="input"
                            placeholder="Hardcoded value"
                            value={mapConfig.value}
                            onChange={e => handleMapChange(f.name, 'value', e.target.value)}
                            style={{ width: '100%' }}
                          />
                        )}

                        {mapConfig.type === 'formula' && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                              position: 'relative',
                            }}
                          >
                            <textarea
                              className="input"
                              placeholder="Drop chips here or type e.g. ${FirstName} ${LastName}"
                              value={mapConfig.value}
                              onChange={e =>
                                handleTextareaChange(e, f.name, val =>
                                  handleMapChange(f.name, 'value', val)
                                )
                              }
                              onKeyDown={e =>
                                handleKeyDown(e, f.name, mapConfig.value, val =>
                                  handleMapChange(f.name, 'value', val)
                                )
                              }
                              onBlur={() => setTimeout(() => setAcAnchor(null), 150)}
                              style={{
                                width: '100%',
                                minHeight: '60px',
                                fontFamily: 'monospace',
                                fontSize: '12px',
                                resize: 'vertical',
                                borderColor: isDragOver ? 'var(--brand)' : '',
                              }}
                            />
                            {acAnchor?.field === f.name &&
                              (() => {
                                const filtered = allSourceFields.filter(h =>
                                  h.toLowerCase().includes(acAnchor.prefix)
                                );
                                return (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: '65px',
                                      left: 0,
                                      background: 'var(--bg-elevated)',
                                      border: '1px solid var(--brand)',
                                      borderRadius: '4px',
                                      zIndex: 100,
                                      maxHeight: '150px',
                                      overflowY: 'auto',
                                      width: '100%',
                                      boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                                    }}
                                  >
                                    {filtered.map((h, i) => (
                                      <div
                                        key={h}
                                        style={{
                                          padding: '6px 10px',
                                          cursor: 'pointer',
                                          fontSize: '12px',
                                          background:
                                            acAnchor.selectedIndex === i
                                              ? 'var(--brand)'
                                              : 'transparent',
                                          color:
                                            acAnchor.selectedIndex === i ? 'white' : 'var(--text)',
                                        }}
                                        onMouseDown={e => {
                                          e.preventDefault();
                                          insertAutoComplete(
                                            f.name,
                                            h,
                                            mapConfig.value,
                                            val => handleMapChange(f.name, 'value', val),
                                            acAnchor.cursor
                                          );
                                        }}
                                      >
                                        {h}
                                      </div>
                                    ))}
                                    {filtered.length === 0 && (
                                      <div
                                        style={{
                                          padding: '6px 10px',
                                          fontSize: '12px',
                                          color: 'var(--text-faint)',
                                        }}
                                      >
                                        No matching columns
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                              {allSourceFields.slice(0, 5).map(h => (
                                <button
                                  key={h}
                                  className="btn btn-ghost"
                                  style={{ padding: '2px 6px', fontSize: '10px' }}
                                  onClick={() => insertFormulaVar(f.name, h)}
                                >
                                  + {h}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        {hasValue ? (
                          <div
                            style={{
                              background: 'var(--bg-elevated)',
                              padding: '6px 10px',
                              borderRadius: '4px',
                              border: '1px solid var(--border-soft)',
                              fontSize: '12px',
                              fontFamily: 'monospace',
                              wordBreak: 'break-all',
                              maxHeight: '100px',
                              overflowY: 'auto',
                            }}
                          >
                            {previewValue || (
                              <span style={{ color: 'var(--text-faint)', fontStyle: 'italic' }}>
                                empty output
                              </span>
                            )}
                          </div>
                        ) : (
                          <span
                            style={{
                              color: 'var(--text-faint)',
                              fontSize: '12px',
                              fontStyle: 'italic',
                            }}
                          >
                            Unmapped
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ marginTop: '16px', textAlign: 'center' }}>
        <button
          className="btn btn-ghost"
          onClick={() => setShowOptionalFields(!showOptionalFields)}
        >
          {showOptionalFields ? 'Hide Optional Fields' : 'Show All Optional Fields'}
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '30px' }}>
        <button className="btn btn-ghost" onClick={() => setStep(STEP_SETUP)}>
          Back
        </button>
        <button className="btn btn-danger" onClick={handleExecute}>
          Confirm & Execute Import
        </button>
      </div>
    </div>
  );
}
