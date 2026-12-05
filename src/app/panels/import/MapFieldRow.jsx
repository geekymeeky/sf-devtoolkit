// One Salesforce field in the mapping table: how it gets its value (column, constant,
// formula, or lookup by name / external ID) and a preview from the first row.
import React from 'react';

export function MapFieldRow({
  f,
  operation,
  mapping,
  fileData,
  evaluateMapping,
  dragOverField,
  hoveredCsv,
  doesSfUseCsv,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  setHoveredSfField,
  handleMapChange,
  allSourceFields,
  handleTextareaChange,
  handleKeyDown,
  setAcAnchor,
  acAnchor,
  insertAutoComplete,
  insertFormulaVar,
  lookupTargets,
  loadLookupTarget,
}) {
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
            <span style={{ color: 'var(--danger)', fontSize: '16px' }} title="Required Field">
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
          aria-label={`How ${f.label} gets its value`}
          onChange={e => {
            handleMapChange(f.name, 'type', e.target.value);
            if (e.target.value === 'lookup') {
              loadLookupTarget(f);
              handleMapChange(f.name, 'matchBy', 'Name');
            }
          }}
          style={{ width: '100%', fontSize: '13px' }}
        >
          <option value="column">CSV column</option>
          <option value="constant">Constant value</option>
          <option value="formula">Formula</option>
          {f.type === 'reference' && f.relationshipName && (
            <option value="lookup">Lookup (name or external ID)</option>
          )}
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

        {mapConfig.type === 'lookup' &&
          (() => {
            const target = f.referenceTo?.[0];
            const info = lookupTargets[target];
            return (
              <div className="lookup-map">
                <select
                  className="input"
                  aria-label={`Column with the ${target}`}
                  value={mapConfig.value}
                  onChange={e => handleMapChange(f.name, 'value', e.target.value)}
                >
                  <option value="">-- Column --</option>
                  {allSourceFields.map(h => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <select
                  className="input"
                  aria-label={`Match ${target} by`}
                  value={mapConfig.matchBy || 'Name'}
                  onChange={e => handleMapChange(f.name, 'matchBy', e.target.value)}
                >
                  <option value="Name">
                    {target}{' '}
                    {info?.nameField && info.nameField !== 'Name' ? info.nameField : 'name'}
                  </option>
                  <option value="Id">{target} Id</option>
                  {(info?.externalIds || []).map(x => (
                    <option key={x} value={x}>
                      External ID: {x}
                    </option>
                  ))}
                </select>
                <div className="lookup-hint">
                  {mapConfig.matchBy === 'Name'
                    ? 'Names are looked up before the upload; unmatched or duplicate names are listed.'
                    : mapConfig.matchBy === 'Id'
                      ? 'The column holds record Ids.'
                      : `Uploads as ${f.relationshipName}.${mapConfig.matchBy}; Salesforce finds the record.`}
                </div>
              </div>
            );
          })()}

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
                handleTextareaChange(e, f.name, val => handleMapChange(f.name, 'value', val))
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
                          background: acAnchor.selectedIndex === i ? 'var(--brand)' : 'transparent',
                          color: acAnchor.selectedIndex === i ? 'white' : 'var(--text)',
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
              <span style={{ color: 'var(--text-faint)', fontStyle: 'italic' }}>empty output</span>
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
}
