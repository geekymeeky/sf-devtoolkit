// @vitest-environment jsdom
// Component tests: the results grid edit → save → error rows flow, the Import mapping
// step, and the production confirmation.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { installChrome, resp } from './helpers/chromeMock.js';

let storage, AppContext, ConfirmWriteModal, QueryPanel, MapStep;
const ORG = { id: 'o1', label: 'Acme UAT', env: 'sandbox', instanceUrl: 'https://acme.my.salesforce.com' };

const ctx = overrides => ({
  toast: vi.fn(),
  toastWrite: vi.fn(),
  confirmWrite: async () => true,
  navigate: vi.fn(),
  getActiveOrg: async () => ORG,
  refreshOrgSwitcher: vi.fn(),
  escapeHtml: s => s,
  ...overrides,
});

function withApp(ui, value = ctx()) {
  return render(<AppContext.Provider value={value}>{ui}</AppContext.Provider>);
}

beforeAll(async () => {
  installChrome();
  // jsdom lacks these browser APIs the editor and grid touch.
  window.matchMedia ||= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.ResizeObserver ||= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ||= () => {};
  storage = await import('../src/lib/storage.js');
  ({ AppContext } = await import('../src/app/AppContext.jsx'));
  ({ ConfirmWriteModal } = await import('../src/app/ConfirmWrite.jsx'));
  ({ QueryPanel } = await import('../src/app/panels/QueryPanel.jsx'));
  ({ MapStep } = await import('../src/app/panels/import/MapStep.jsx'));
  await storage.loadSession();
  await storage.loadUnencryptedTokensIfAny();
  await storage.saveOrg(ORG);
  await storage.setActiveOrgId(ORG.id);
  await storage.setTokens(ORG.id, { accessToken: 'T', refreshToken: null, instanceUrl: ORG.instanceUrl });
});

afterEach(cleanup);

describe('production confirmation', () => {
  it('keeps Confirm disabled until the org name is typed', async () => {
    const onResolve = vi.fn();
    render(
      <ConfirmWriteModal
        request={{ org: { ...ORG, env: 'production', label: 'Acme Prod' }, title: 'Save?', summary: 'Update 1 record' }}
        onResolve={onResolve}
      />
    );
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Type Acme Prod to confirm' }), {
      target: { value: 'acme prod' },
    });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(onResolve).toHaveBeenCalledWith(true);
  });

  it('Escape cancels', () => {
    const onResolve = vi.fn();
    render(<ConfirmWriteModal request={{ org: { ...ORG, env: 'production' }, title: 'Save?' }} onResolve={onResolve} />);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onResolve).toHaveBeenCalledWith(false);
  });

  it('sandboxes need no typing', () => {
    render(<ConfirmWriteModal request={{ org: ORG, title: 'Save?' }} onResolve={() => {}} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm' }).disabled).toBe(false);
  });
});

describe('results grid: edit → save → error rows', () => {
  const records = [
    { attributes: { type: 'Account' }, Id: '001000000000001AAA', Name: 'Globex' },
    { attributes: { type: 'Account' }, Id: '001000000000002AAA', Name: 'Initech' },
  ];
  let patched;
  beforeEach(() => {
    patched = null;
    globalThis.fetch = vi.fn(async (url, opts = {}) => {
      const u = String(url);
      if (/\/query\?q=/.test(u)) return resp(200, { totalSize: 2, done: true, records });
      if (/\/sobjects\/Account\/describe/.test(u))
        return resp(200, { name: 'Account', fields: [{ name: 'Id', type: 'id' }, { name: 'Name', type: 'string', updateable: true }] });
      if (/\/composite\/sobjects/.test(u) && opts.method === 'PATCH') {
        patched = JSON.parse(opts.body);
        return resp(200, [
          { id: records[0].Id, success: true, errors: [] },
          { id: records[1].Id, success: false, errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'Name is reserved' }] },
        ]);
      }
      return resp(200, {});
    });
  });

  it('saves edits, keeps the failed row pending and marks it with the error', async () => {
    const toastWrite = vi.fn();
    withApp(<QueryPanel />, ctx({ toastWrite }));
    const editor = await screen.findByRole('textbox', { name: 'SOQL editor' });
    fireEvent.change(editor, { target: { value: 'SELECT Id, Name FROM Account' } });
    fireEvent.click(screen.getByRole('button', { name: /^Run/ }));
    await screen.findByText('Initech');
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(c => /describe/.test(String(c[0])))).toBe(true));

    for (const [text, value] of [
      ['Globex', 'Globex Corp'],
      ['Initech', 'Initrode'],
    ]) {
      fireEvent.doubleClick(screen.getByText(text).closest('td'));
      const input = await waitFor(() => {
        const el = document.querySelector('table.results-table tbody input');
        if (!el) throw new Error(`no editor for ${text}: ${document.querySelector('table.results-table')?.outerHTML.slice(0, 300)}`);
        return el;
      });
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Commit Changes/ }));
    });

    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched.records.map(r => r.Name)).toEqual(['Globex Corp', 'Initrode']);
    await waitFor(() =>
      expect(toastWrite).toHaveBeenCalledWith(
        expect.stringMatching(/1 saved, 1 failed/),
        'warning'
      )
    );
    const errorRow = document.querySelector('tr[title*="Name is reserved"]');
    expect(errorRow).not.toBeNull();
    expect(errorRow.textContent).toContain('Initrode');
    expect(screen.getByText('Globex Corp')).toBeTruthy();
  });
});

describe('Import mapping step', () => {
  const fields = [
    { name: 'Name', label: 'Account Name', type: 'string', createable: true, nillable: false },
    { name: 'Industry', label: 'Industry', type: 'picklist', createable: true, nillable: true },
  ];
  const imp = overrides => ({
    toast: vi.fn(),
    toastWrite: vi.fn(),
    setStep: vi.fn(),
    fileHeaders: ['Company', 'Sector'],
    fileData: [['Globex', 'Tech']],
    selectedObject: 'Account',
    operation: 'insert',
    objectFields: fields,
    mapping: { Name: { type: 'column', value: 'Company' } },
    setMapping: vi.fn(),
    customSourceFields: [],
    setCustomSourceFields: vi.fn(),
    savedMappings: [],
    saveMappingTemplate: vi.fn(),
    handleMapChange: vi.fn(),
    insertFormulaVar: vi.fn(),
    handleExecute: vi.fn(),
    ...overrides,
  });

  it('shows source columns with sample values and a preview of the mapped value', () => {
    render(<MapStep imp={imp()} />);
    expect(screen.getAllByText('Company').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sector').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Globex/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Account Name').length).toBeGreaterThan(0);
  });

  it('runs the import from the execute button', () => {
    const handleExecute = vi.fn();
    render(<MapStep imp={imp({ handleExecute })} />);
    fireEvent.click(screen.getByRole('button', { name: /^Run import/ }));
    expect(handleExecute).toHaveBeenCalled();
  });

  it('dropping a column on a field maps it', () => {
    const handleMapChange = vi.fn();
    render(<MapStep imp={imp({ handleMapChange })} />);
    const row = screen.getAllByText('Account Name').map(el => el.closest('tr.sf-field-row')).find(Boolean);
    fireEvent.drop(row, { dataTransfer: { getData: () => 'Sector', setData() {} } });
    expect(handleMapChange).toHaveBeenCalledWith('Name', 'value', 'Sector');
  });
});
