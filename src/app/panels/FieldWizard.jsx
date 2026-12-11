// New custom field: a small form, checked locally, created through the Tooling API after
// the usual write confirmation (typing the org name on production), and optionally made
// visible through permission sets.
import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Dialog } from '../Dialog.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { getDescribe } from '../../lib/describeCache.js';
import {
  FIELD_TYPES,
  apiNameFromLabel,
  validateField,
  customFieldBody,
  fieldPermissionRecords,
} from '../../lib/fieldCreator.js';

const EMPTY = {
  label: '',
  name: '',
  type: 'Text',
  length: 255,
  precision: 18,
  scale: 0,
  lines: 5,
  values: '',
  referenceTo: '',
  relationshipName: '',
  description: '',
  helpText: '',
  required: false,
  unique: false,
  externalId: false,
  defaultChecked: false,
};

export function FieldWizard({ org, object, objects = [], onClose, onCreated }) {
  const { toast, toastWrite, confirmWrite } = useApp();
  const [f, setF] = useState({ ...EMPTY, object });
  const [nameTouched, setNameTouched] = useState(false);
  const [existing, setExisting] = useState([]);
  const [permSets, setPermSets] = useState([]);
  const [grant, setGrant] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getDescribe(org, f.object)
      .then(({ data }) => setExisting((data.fields || []).map(x => x.name)))
      .catch(() => setExisting([]));
  }, [org, f.object]);
  useEffect(() => {
    sfClient
      .query(
        org,
        'SELECT Id, Label, Name FROM PermissionSet WHERE IsOwnedByProfile = false AND IsCustom = true ORDER BY Label LIMIT 200'
      )
      .then(r => setPermSets(r.records || []))
      .catch(() => setPermSets([]));
  }, [org]);

  const set = patch => setF(prev => ({ ...prev, ...patch }));
  const def = FIELD_TYPES.find(t => t.type === f.type) || {};
  const errors = useMemo(() => validateField(f, existing), [f, existing]);

  const create = async () => {
    const body = customFieldBody(f);
    const ok = await confirmWrite({
      org,
      always: true,
      title: `Create ${body.FullName}?`,
      summary: `Adds a ${def.label} field. Fields can be deleted later in Setup, but data in them is lost.`,
      detail: JSON.stringify(body.Metadata, null, 2),
      actionLabel: 'Create field',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await sfClient.authedFetch(
        org,
        await sfClient.dataPath('/tooling/sobjects/CustomField', org),
        {
          method: 'POST',
          body,
          audit: {
            kind: 'create-field',
            objectName: f.object,
            summary: `Created field ${body.FullName}`,
          },
        }
      );
      let note = '';
      if (grant.length) {
        const res = await sfClient.authedFetch(
          org,
          await sfClient.dataPath('/composite/sobjects', org),
          {
            method: 'POST',
            body: { allOrNone: false, records: fieldPermissionRecords(body.FullName, grant) },
            audit: {
              kind: 'field-permissions',
              objectName: f.object,
              summary: `Granted access to ${body.FullName} in ${grant.length} permission set(s)`,
            },
          }
        );
        const failed = (Array.isArray(res) ? res : [res]).filter(r => !r?.success);
        note = failed.length
          ? ` Access wasn't granted in ${failed.length} permission set(s): ${failed[0].errors?.[0]?.message || 'error'}.`
          : ` Access granted in ${grant.length} permission set(s).`;
      }
      await getDescribe(org, f.object, { force: true }).catch(() => {});
      toastWrite(
        `Created ${body.FullName}.${note}`,
        note.includes("wasn't") ? 'warning' : 'success'
      );
      onCreated?.(body.FullName);
      onClose();
    } catch (e) {
      toast(`Couldn't create the field: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={onClose} width="560px" className="field-wizard">
      <h2>New field on {f.object}</h2>
      <div className="fw-body">
        <label className="sec-field">
          <span>Object</span>
          <input
            className="input mono"
            list="fw-objects"
            value={f.object}
            onChange={e => set({ object: e.target.value })}
          />
          <datalist id="fw-objects">
            {objects.map(o => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </label>
        <div className="fw-row">
          <label className="sec-field">
            <span>Label</span>
            <input
              className="input"
              autoFocus
              value={f.label}
              onChange={e =>
                set({
                  label: e.target.value,
                  ...(nameTouched ? {} : { name: apiNameFromLabel(e.target.value) }),
                })
              }
            />
          </label>
          <label className="sec-field">
            <span>API name</span>
            <span className="fw-name">
              <input
                className="input mono"
                value={f.name}
                onChange={e => {
                  setNameTouched(true);
                  set({ name: e.target.value });
                }}
              />
              <span className="mono sec-dim">__c</span>
            </span>
          </label>
        </div>
        <label className="sec-field">
          <span>Type</span>
          <select
            className="input"
            value={f.type}
            onChange={e =>
              set({ type: e.target.value, length: e.target.value === 'LongTextArea' ? 32768 : 255 })
            }
          >
            {FIELD_TYPES.map(t => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {def.length && (
          <label className="sec-field">
            <span>Length</span>
            <input
              className="input"
              type="number"
              value={f.length}
              onChange={e => set({ length: e.target.value })}
            />
          </label>
        )}
        {def.precision && (
          <div className="fw-row">
            <label className="sec-field">
              <span>Total digits</span>
              <input
                className="input"
                type="number"
                value={f.precision}
                onChange={e => set({ precision: e.target.value })}
              />
            </label>
            <label className="sec-field">
              <span>Decimal places</span>
              <input
                className="input"
                type="number"
                value={f.scale}
                onChange={e => set({ scale: e.target.value })}
              />
            </label>
          </div>
        )}
        {def.values && (
          <label className="sec-field">
            <span>Values, one per line</span>
            <textarea
              className="input"
              rows={4}
              value={f.values}
              onChange={e => set({ values: e.target.value })}
            />
          </label>
        )}
        {def.reference && (
          <div className="fw-row">
            <label className="sec-field">
              <span>Looks up</span>
              <input
                className="input mono"
                list="fw-objects"
                value={f.referenceTo}
                onChange={e => set({ referenceTo: e.target.value })}
              />
            </label>
            <label className="sec-field">
              <span>Relationship name</span>
              <input
                className="input mono"
                value={f.relationshipName}
                placeholder={f.name ? `${f.name}s` : ''}
                onChange={e => set({ relationshipName: e.target.value })}
              />
            </label>
          </div>
        )}
        {f.type === 'Checkbox' ? (
          <label className="fw-check">
            <input
              type="checkbox"
              checked={f.defaultChecked}
              onChange={e => set({ defaultChecked: e.target.checked })}
            />
            Checked by default
          </label>
        ) : (
          <div className="fw-checks">
            {!['TextArea', 'LongTextArea'].includes(f.type) && (
              <label className="fw-check">
                <input
                  type="checkbox"
                  checked={f.required}
                  onChange={e => set({ required: e.target.checked })}
                />
                Required
              </label>
            )}
            {['Text', 'Number', 'Email'].includes(f.type) && (
              <>
                <label className="fw-check">
                  <input
                    type="checkbox"
                    checked={f.unique}
                    onChange={e => set({ unique: e.target.checked })}
                  />
                  Unique
                </label>
                <label className="fw-check">
                  <input
                    type="checkbox"
                    checked={f.externalId}
                    onChange={e => set({ externalId: e.target.checked })}
                  />
                  External ID
                </label>
              </>
            )}
          </div>
        )}
        <label className="sec-field">
          <span>Help text (optional)</span>
          <input
            className="input"
            value={f.helpText}
            onChange={e => set({ helpText: e.target.value })}
          />
        </label>
        {permSets.length > 0 && (
          <fieldset className="fw-perms">
            <legend>Give access through permission sets (optional)</legend>
            <div className="fw-perm-list">
              {permSets.map(p => (
                <label key={p.Id} className="fw-check">
                  <input
                    type="checkbox"
                    checked={grant.includes(p.Id)}
                    onChange={e =>
                      setGrant(g => (e.target.checked ? [...g, p.Id] : g.filter(x => x !== p.Id)))
                    }
                  />
                  {p.Label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {errors.length > 0 && (f.label || f.name) && (
          <ul className="fw-errors" role="alert">
            {errors.map(e => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={create} disabled={busy || errors.length > 0}>
          {busy ? 'Creating…' : 'Create field'}
        </button>
      </div>
    </Dialog>
  );
}
