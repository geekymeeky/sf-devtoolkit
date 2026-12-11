// Export the current results: three downloads (CSV, Excel, JSON), and "Copy as…" for the
// formats people paste somewhere else.
import React from 'react';
import * as exportUtils from '../../../lib/exportUtils.js';
import { inferSchemaFromJson, generateApexFromSchema } from '../../../lib/apexGenerator.js';
import { Icon } from '../../icons.jsx';
import { exportFilenameBase } from './shared.js';

const objectOf = soql => (String(soql || '').match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i) || [])[1];

export function ExportMenu({ tab, org, open, setOpen, toast }) {
  const records = tab.state.records || [];
  const base = exportFilenameBase(tab.state.lastSoql, org);
  const object = objectOf(tab.state.lastSoql || tab.soql) || 'records';

  const act = fn => async () => {
    try {
      await fn();
    } catch (e) {
      toast(e.message || 'Export failed', 'error');
    }
    setOpen(false);
  };
  const copy = (text, what) =>
    navigator.clipboard.writeText(text).then(() => toast(`Copied ${what}`, 'success'));

  return (
    <div className="menu-container" style={{ position: 'relative' }}>
      <button
        className={`btn btn-ghost btn-sm ${open ? 'active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => {
          setOpen(!open);
          e.stopPropagation();
        }}
      >
        <Icon name="download" size={14} /> Export <Icon name="chevronDown" size={12} />
      </button>
      {open && (
        <div className="dropdown-menu dropdown-menu-right" role="menu" style={{ zIndex: 60 }}>
          <div className="dropdown-label">Download</div>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() => exportUtils.downloadCsv(records, base))}
          >
            CSV
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(async () => {
              // Loaded on demand: the writer is only needed when someone asks for Excel.
              const { toXlsx } = await import('../../../lib/xlsx.js');
              exportUtils.downloadBlob(
                toXlsx(records, { sheetName: object }),
                `${base}.xlsx`,
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              );
            })}
          >
            Excel (.xlsx)
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() => exportUtils.downloadJson(records, base))}
          >
            JSON
          </button>
          <div className="dropdown-divider" />
          <div className="dropdown-label">Copy as</div>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() =>
              copy(exportUtils.toTsv(records), 'as a table (paste into Excel or Sheets)')
            )}
          >
            Table for Excel / Sheets (TSV)
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() => copy(exportUtils.toMarkdown(records), 'as Markdown'))}
          >
            Markdown table
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() =>
              copy(exportUtils.toSqlInsert(records, object), 'SQL INSERT statements')
            )}
          >
            SQL INSERT statements
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() => copy(exportUtils.toApexTestData(records, object), 'Apex test data'))}
          >
            Apex test data
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() => {
              if (!records.length) throw new Error('No records to generate schema from');
              const map = inferSchemaFromJson(records, 'QueryResultWrapper');
              return copy(generateApexFromSchema(map, 'QueryResultWrapper'), 'Apex wrapper');
            })}
          >
            Apex wrapper class
          </button>
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={act(() =>
              copy(`[${(tab.state.lastSoql || tab.soql).trim()}]`, 'as Apex [SELECT]')
            )}
          >
            Query as Apex [SELECT]
          </button>
        </div>
      )}
    </div>
  );
}
