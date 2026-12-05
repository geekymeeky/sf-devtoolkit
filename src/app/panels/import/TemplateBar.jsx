// Import templates on the mapping step: load (switching object and operation when the
// template is for another object), save the current mapping, delete.
import React, { useState } from 'react';

export function TemplateBar({
  toast,
  savedMappings,
  selectedObject,
  saveMappingTemplate,
  applyTemplate,
  deleteMappingTemplate,
  setMapping,
}) {
  const [mappingName, setMappingName] = useState('');
  const [chosenTemplate, setChosenTemplate] = useState('');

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
    if (!match) return;
    setChosenTemplate(match.name);
    if (match.object && match.object !== selectedObject) {
      // A template is a whole import: switch object and operation too.
      applyTemplate(match);
      return;
    }
    setMapping(match.mapping);
    toast('Mapping applied', 'success');
  };

  return (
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
              {m.object ? ` (${m.operation} ${m.object})` : ''}
            </option>
          ))}
        </select>
      )}
      {chosenTemplate && (
        <button
          className="btn btn-ghost btn-sm"
          title={`Delete template "${chosenTemplate}"`}
          onClick={async () => {
            if (!window.confirm(`Delete the template "${chosenTemplate}"?`)) return;
            await deleteMappingTemplate(chosenTemplate);
            setChosenTemplate('');
            toast('Template deleted', 'success');
          }}
        >
          Delete
        </button>
      )}
      <div style={{ display: 'flex', gap: '4px' }}>
        <input
          type="text"
          className="input"
          placeholder="Template Name"
          aria-label="Template name"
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
  );
}
