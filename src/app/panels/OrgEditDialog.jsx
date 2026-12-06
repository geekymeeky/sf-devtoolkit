// Orgs → Add / Edit: label, group, type, tags, notes, Salesforce tab marker, read-only,
// and (with the vault on) saved credentials. A new org signs in with OAuth on save.
import React from 'react';
import * as storage from '../../lib/storage.js';
import * as oauth from '../../lib/oauth.js';
import * as sfClient from '../../lib/sfClient.js';
import { explainOAuthError, effectiveClientId } from '../../lib/oauthSetup.js';
import { Dialog as Modal } from '../Dialog.jsx';

export function OrgEditDialog({
  editOrg,
  setEditOrg,
  editCreds,
  vaultEnabled,
  loadData,
  toast,
  navigate,
}) {
  return (
    <Modal onClose={() => setEditOrg(null)}>
      <h2>{editOrg.isNew ? 'Add Org' : 'Edit Org'}</h2>
      <div
        key={editOrg.id || 'new'}
        style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
            Alias / Label
          </span>
          <input type="text" defaultValue={editOrg.label} id="editOrgLabel" />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>Group</span>
          <input
            type="text"
            defaultValue={editOrg.group || ''}
            id="editOrgGroup"
            placeholder="e.g. Acme Corp"
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
            Environment
          </span>
          <select defaultValue={editOrg.env} id="editOrgEnv">
            <option value="production">Production</option>
            <option value="sandbox">Sandbox</option>
            <option value="scratch">Scratch Org</option>
            <option value="custom">Custom</option>
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
            Tags (comma separated)
          </span>
          <input
            type="text"
            defaultValue={(editOrg.tags || []).join(', ')}
            id="editOrgTags"
            placeholder="e.g. dev, core"
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>Notes</span>
          <textarea
            id="editOrgNotes"
            rows={2}
            defaultValue={editOrg.notes || ''}
            placeholder="e.g. Refreshed monthly; ask Priya before deploying"
          />
        </label>

        <fieldset className="org-marker-fields">
          <legend>Salesforce tab marker</legend>
          <p>
            Shows a title prefix such as [PROD] and a colored icon on this org&apos;s Salesforce
            tabs. On by default for production orgs.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              id="editOrgMarker"
              aria-label="Tab marker"
              defaultValue={
                editOrg.marker === false ? 'off' : editOrg.marker === true ? 'on' : 'auto'
              }
            >
              <option value="auto">Automatic</option>
              <option value="on">Always</option>
              <option value="off">Never</option>
            </select>
            <input
              type="text"
              id="editOrgMarkerLabel"
              aria-label="Marker label"
              placeholder="Label, e.g. UAT"
              maxLength={16}
              defaultValue={editOrg.markerLabel || ''}
              style={{ width: 130 }}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                id="editOrgUseColor"
                defaultChecked={!!editOrg.color}
                aria-label="Use a custom color"
              />
              Color
              <input
                type="color"
                id="editOrgColor"
                aria-label="Marker color"
                defaultValue={editOrg.color || '#c23934'}
              />
            </label>
          </div>
        </fieldset>

        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            marginTop: 12,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            id="editOrgReadOnly"
            defaultChecked={!!editOrg.readOnly}
            style={{ marginTop: 2 }}
          />
          <span>
            <span style={{ fontWeight: 600 }}>Read-only</span>
            <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-dim)' }}>
              Block every change to data and metadata from DevToolkit (edits, imports, deletes,
              anonymous Apex, deploys). Queries and exports still work.
            </span>
          </span>
        </label>

        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            marginTop: 12,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            id="editOrgQuietBand"
            defaultChecked={!!editOrg.quietProdBand}
            style={{ marginTop: 2 }}
          />
          <span>
            <span style={{ fontWeight: 600 }}>Quiet production band</span>
            <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-dim)' }}>
              For production orgs: show a thin red stripe instead of the labeled band at the top of
              DevToolkit. Typed confirmation for changes stays on.
            </span>
          </span>
        </label>

        {vaultEnabled && (
          <div
            style={{
              marginTop: '12px',
              padding: '12px',
              background: 'var(--surface)',
              borderRadius: '6px',
              border: '1px solid var(--border)',
            }}
          >
            <h3 style={{ fontSize: '13px', margin: '0 0 8px 0' }}>Credentials Vault (Optional)</h3>
            <p style={{ fontSize: '11.5px', color: 'var(--text-dim)', marginBottom: '12px' }}>
              Stored in encrypted vault for Smart Launch fallback.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input
                type="text"
                id="editOrgUsername"
                defaultValue={editCreds?.username || ''}
                placeholder="Username"
              />
              <input
                type="password"
                id="editOrgPassword"
                defaultValue={editCreds?.password || ''}
                placeholder="Password"
              />
              <input
                type="password"
                id="editOrgSecToken"
                defaultValue={editCreds?.securityToken || ''}
                placeholder="Security Token (if required)"
              />
            </div>
          </div>
        )}
      </div>
      <div className="modal-actions" style={{ marginTop: '24px' }}>
        <button className="btn btn-ghost" onClick={() => setEditOrg(null)}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={async () => {
            const settings = await storage.getSettings();
            const clientId = effectiveClientId(settings);

            if (editOrg.isNew && !clientId) {
              toast(
                'Add a Consumer Key first. Settings → OAuth setup guide walks you through it.',
                'error'
              );
              setEditOrg(null);
              navigate('settings');
              return;
            }

            const updated = {
              ...editOrg,
              label: document.getElementById('editOrgLabel').value.trim() || editOrg.label,
              group: document.getElementById('editOrgGroup').value.trim() || null,
              env: document.getElementById('editOrgEnv').value,

              tags: document
                .getElementById('editOrgTags')
                .value.split(',')
                .map(s => s.trim())
                .filter(Boolean),
              readOnly: document.getElementById('editOrgReadOnly').checked,
              quietProdBand: document.getElementById('editOrgQuietBand').checked || undefined,
              notes: document.getElementById('editOrgNotes').value.trim() || null,
              marker: { on: true, off: false }[document.getElementById('editOrgMarker').value],
              markerLabel:
                document.getElementById('editOrgMarkerLabel').value.trim().toUpperCase() || null,
              color: document.getElementById('editOrgUseColor').checked
                ? document.getElementById('editOrgColor').value
                : null,
            };
            if (updated.marker === undefined) delete updated.marker;

            let newTokens = null;

            if (editOrg.isNew) {
              try {
                toast('Opening Salesforce login...', 'info');
                newTokens = await oauth.login({ env: updated.env, clientId });
                updated.id = Math.random().toString(36).slice(2);
                updated.createdAt = Date.now();
                updated.instanceUrl = newTokens.instanceUrl;

                try {
                  const identity = await oauth.fetchIdentity(
                    newTokens.identityUrl,
                    newTokens.accessToken
                  );
                  if (identity) updated.username = identity.username;

                  const orgRes = await fetch(
                    `${newTokens.instanceUrl}${await sfClient.dataPath(`/query/?q=${encodeURIComponent('SELECT Id, Name, IsSandbox FROM Organization LIMIT 1')}`)}`,
                    {
                      headers: { Authorization: `Bearer ${newTokens.accessToken}` },
                    }
                  );
                  if (orgRes.ok) {
                    const orgData = await orgRes.json();
                    const first = orgData.records?.[0];
                    if (first?.Name && (!updated.label || updated.label === 'New Org')) {
                      updated.label = first.Name;
                    }
                  }
                } catch (e) {}

                delete updated.isNew;
              } catch (e) {
                const why = explainOAuthError(e.message);
                toast(why ? `${why.title}. ${why.fix}` : e.message, 'error');
                return;
              }
            }

            await storage.saveOrg(updated);

            if (newTokens) {
              await storage.setTokens(updated.id, newTokens);
            }

            if (vaultEnabled) {
              const u = document.getElementById('editOrgUsername')?.value.trim();
              const p = document.getElementById('editOrgPassword')?.value;
              const s = document.getElementById('editOrgSecToken')?.value;
              if (u || p) {
                await storage.setCredentials(updated.id, u, p, s);
              } else if (!editOrg.isNew) {
                await storage.setCredentials(updated.id, null, null, null); // clear
              }
            }

            setEditOrg(null);

            await loadData();
            toast(editOrg.isNew ? 'Org connected via OAuth' : 'Org updated', 'success');
          }}
        >
          Save Changes
        </button>
      </div>
    </Modal>
  );
}
