// Settings → Backup and restore: orgs, saved queries, history, import templates and
// settings in one file, optionally encrypted. Tokens stay out unless the vault is on.
import React, { useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import * as backup from '../../lib/backup.js';
import { downloadBlob } from '../../lib/exportUtils.js';
import { extensionVersion } from '../links.js';
import { Dialog } from '../Dialog.jsx';

export function BackupSettings({ vaultOn }) {
  const { toast } = useApp();
  const fileRef = useRef(null);
  const [encrypt, setEncrypt] = useState(true);
  const [pass, setPass] = useState('');
  const [includeVault, setIncludeVault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // { text, backup?, needsPass, error }
  const [restorePass, setRestorePass] = useState('');

  const doExport = async () => {
    if (encrypt && pass.length < 8) {
      toast('Use a passphrase of at least 8 characters, or turn encryption off.', 'error');
      return;
    }
    setBusy(true);
    try {
      const local = await storage.getAllLocal();
      const history = await storage.getHistory().catch(() => []);
      let file = backup.collectBackup({
        local,
        history,
        includeVault,
        appVersion: extensionVersion?.() || '',
      });
      if (encrypt) file = await backup.encryptBackup(file, pass);
      const day = new Date().toISOString().slice(0, 10);
      downloadBlob(
        JSON.stringify(file, null, 2),
        `sf-devtoolkit-backup-${day}.json`,
        'application/json'
      );
      toast('Backup downloaded.', 'success');
      setPass('');
    } catch (e) {
      toast(`Backup failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const read = async (text, passphrase) => {
    try {
      const b = await backup.readBackup(text, passphrase);
      setPending({ text, backup: b });
    } catch (e) {
      setPending({
        text,
        needsPass: e.code === 'NEEDS_PASSPHRASE' || e.code === 'BAD_PASSPHRASE',
        error: e.code === 'NEEDS_PASSPHRASE' ? '' : e.message,
      });
    }
  };

  const onFile = async e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setRestorePass('');
    await read(await f.text());
  };

  const doRestore = async () => {
    setBusy(true);
    try {
      const current = await storage.getAllLocal();
      const plan = backup.planRestore(current, pending.backup);
      await storage.applyRestore(plan);
      setPending(null);
      toast(
        plan.skippedVault
          ? 'Restored. Tokens in the backup were skipped because this browser already has some.'
          : 'Restored. Reloading…',
        plan.skippedVault ? 'warning' : 'success'
      );
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      toast(`Restore failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sum = pending?.backup ? backup.summarizeBackup(pending.backup) : null;

  return (
    <section className="settings-section backup-settings" aria-labelledby="backup-title">
      <h3 id="backup-title">Backup and restore</h3>
      <div className="section-desc">
        Saves orgs (without tokens), saved queries, query history, import templates, REST history
        and settings to one file, so you can move to a new browser. Tokens, your AI key and
        credential-like REST headers (Authorization, Cookie…) are left out.
      </div>

      <div className="settings-row">
        <div>
          <div className="settings-row-label">Encrypt the backup</div>
          <div className="settings-row-sub">
            AES-GCM with a key derived from your passphrase. You need it to restore.
          </div>
        </div>
        <input
          type="checkbox"
          aria-label="Encrypt the backup"
          checked={encrypt}
          onChange={e => setEncrypt(e.target.checked)}
        />
      </div>
      {encrypt && (
        <div className="settings-row">
          <div>
            <div className="settings-row-label">Backup passphrase</div>
            <div className="settings-row-sub">At least 8 characters. It isn't stored.</div>
          </div>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            aria-label="Backup passphrase"
            value={pass}
            onChange={e => setPass(e.target.value)}
            style={{ width: 220 }}
          />
        </div>
      )}
      {vaultOn && (
        <div className="settings-row">
          <div>
            <div className="settings-row-label">Include encrypted tokens</div>
            <div className="settings-row-sub">
              Adds the token vault as it is stored now, still locked with your Recovery Key. It
              holds your org tokens and your AI key. It's restored only into a browser with no
              tokens yet.
            </div>
          </div>
          <input
            type="checkbox"
            aria-label="Include encrypted tokens"
            checked={includeVault}
            onChange={e => setIncludeVault(e.target.checked)}
          />
        </div>
      )}
      <div className="backup-actions">
        <button className="btn btn-primary btn-sm" onClick={doExport} disabled={busy}>
          Download backup
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
        >
          Restore from file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="backup-file"
          onChange={onFile}
        />
      </div>

      {pending && (
        <Dialog onClose={() => setPending(null)}>
          <div>
            <h2>Restore backup</h2>
            {pending.error && (
              <p className="backup-error" role="alert">
                {pending.error}
              </p>
            )}
            {pending.needsPass && (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  read(pending.text, restorePass);
                }}
              >
                <label className="settings-row-label" htmlFor="restorePass">
                  This backup is encrypted. Passphrase:
                </label>
                <input
                  id="restorePass"
                  className="input"
                  type="password"
                  value={restorePass}
                  onChange={e => setRestorePass(e.target.value)}
                  style={{ width: '100%', margin: '8px 0' }}
                />
                <button className="btn btn-primary btn-sm" type="submit">
                  Unlock
                </button>
              </form>
            )}
            {sum && (
              <>
                <p className="sec-dim">
                  Made {new Date(pending.backup.createdAt).toLocaleString()}
                  {pending.backup.appVersion ? ` by version ${pending.backup.appVersion}` : ''}.
                  It's merged into what you have: items with the same id or name are replaced.
                </p>
                <ul className="backup-summary">
                  <li>{sum.orgs} orgs</li>
                  <li>{sum.savedQueries} saved queries</li>
                  <li>{sum.history} history entries</li>
                  <li>{sum.importTemplates} import templates</li>
                  <li>{sum.restHistory} REST requests</li>
                  {sum.settings && <li>Settings</li>}
                  {sum.vault && <li>Encrypted tokens</li>}
                </ul>
              </>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={doRestore} disabled={!sum || busy}>
              Restore
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
