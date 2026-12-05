// Security → Access matrix: active users × powerful system permissions, with where each
// one comes from; export to CSV or Excel.
import React, { useState } from 'react';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { downloadBlob, toCsv } from '../../lib/exportUtils.js';
import {
  MATRIX_PERMISSIONS,
  matrixSoql,
  buildAccessMatrix,
  matrixRows,
  permissionCounts,
  missingPermission,
} from '../../lib/accessMatrix.js';

export function AccessMatrix({ org, toast }) {
  const [matrix, setMatrix] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');

  const load = async () => {
    setBusy(true);
    try {
      // Some permissions don't exist in every edition or API version: drop them and retry.
      let perms = MATRIX_PERMISSIONS;
      for (;;) {
        try {
          const { records } = await sfClient.queryAll(org, matrixSoql(perms), {
            maxRecords: 200000,
            onPage: (n, total) =>
              setProgress(`${n.toLocaleString()} of ${Number(total).toLocaleString()} assignments`),
          });
          setMatrix(buildAccessMatrix(records, perms));
          break;
        } catch (e) {
          const gone = missingPermission(e.message, perms);
          if (!gone) throw e;
          perms = perms.filter(p => p !== gone);
        }
      }
    } catch (e) {
      toast(`Couldn't build the matrix: ${e.message}`, 'error');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const stamp = () =>
    `access-matrix-${(org.label || org.id).replace(/[^\w-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}`;
  const exportCsv = () =>
    downloadBlob('﻿' + toCsv(matrixRows(matrix)), `${stamp()}.csv`, 'text/csv;charset=utf-8');
  const exportXlsx = async () => {
    const { toXlsx } = await import('../../lib/xlsx.js');
    downloadBlob(
      toXlsx(matrixRows(matrix), { sheetName: 'Access matrix' }),
      `${stamp()}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  };

  return (
    <div className="sec-body access-matrix">
      <p className="sec-note">
        Lists every active user and which powerful system permissions they hold (Modify All Data,
        View All Data, Author Apex and so on), and the profile or permission set that grants each
        one. Reads permission set assignments only; nothing is changed.
      </p>
      <div className="tests-toolbar" style={{ padding: '0 0 12px', border: 0 }}>
        <button className="btn btn-primary btn-sm" onClick={load} disabled={busy}>
          <Icon name="refresh" size={13} /> {matrix ? 'Rebuild' : 'Build matrix'}
        </button>
        {matrix && (
          <>
            <button className="btn btn-ghost btn-sm" onClick={exportCsv}>
              <Icon name="download" size={13} /> CSV
            </button>
            <button className="btn btn-ghost btn-sm" onClick={exportXlsx}>
              <Icon name="download" size={13} /> Excel
            </button>
            <span className="sec-dim">{matrix.users.length.toLocaleString()} active users</span>
          </>
        )}
        {progress && (
          <span className="sec-dim" role="status">
            {progress}
          </span>
        )}
      </div>
      {matrix && (
        <table className="table">
          <thead>
            <tr>
              <th>Permission</th>
              <th>Users</th>
              <th>Who</th>
            </tr>
          </thead>
          <tbody>
            {permissionCounts(matrix).map(({ perm, users }) => (
              <tr key={perm}>
                <td className="mono">{perm}</td>
                <td>{users}</td>
                <td className="sec-dim">
                  {matrix.users
                    .filter(u => u.perms[perm])
                    .slice(0, 6)
                    .map(u => u.name)
                    .join(', ')}
                  {users > 6 ? ` and ${users - 6} more` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
