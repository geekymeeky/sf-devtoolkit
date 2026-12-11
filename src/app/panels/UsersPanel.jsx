import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { noDialogOpen } from '../Dialog.jsx';
import * as sfClient from '../../lib/sfClient.js';

export function UsersPanel() {
  const { getActiveOrg, toast } = useApp();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const [org, setOrg] = useState(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const activeOrg = await getActiveOrg();
      if (active) {
        setOrg(activeOrg);
        if (activeOrg) loadUsers(activeOrg);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const loadUsers = async (currentOrg = org) => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const res = await sfClient.query(
        currentOrg,
        'SELECT Id, Name, Username, IsActive, Profile.Name, UserRole.Name, Email FROM User WHERE IsActive = true ORDER BY Name ASC LIMIT 200'
      );
      setUsers(res.records || []);
    } catch (e) {
      toast(`Failed to load users: ${e.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loginAs = userId => {
    if (!org || !org.id) return;
    const orgId15 = org.id.substring(0, 15);
    const url = `${org.instanceUrl}/servlet/servlet.su?oid=${orgId15}&suorgadminid=${userId}&targetURL=%2Fhome%2Fhome.jsp`;
    window.open(url, '_blank');
  };

  const filtered = users.filter(
    u =>
      u.Name?.toLowerCase().includes(search.toLowerCase()) ||
      u.Username?.toLowerCase().includes(search.toLowerCase())
  );

  if (!org) return <div className="panel-empty">No active org</div>;

  return (
    <div
      className="panel-container"
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
    >
      <div
        className="panel-header"
        style={{ padding: '16px', borderBottom: '1px solid var(--border)' }}
      >
        <h2>Quick Impersonate (Log In As)</h2>
        <p style={{ color: 'var(--text-dim)', fontSize: '13px', margin: '4px 0 12px' }}>
          Search for an active user and click "Log In As" to instantly impersonate them in a new
          tab.
        </p>
        <div style={{ display: 'flex', gap: '12px' }}>
          <input
            type="text"
            className="input"
            placeholder="Search by name or username..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '300px' }}
            autoFocus={noDialogOpen()}
          />
          <button className="btn btn-ghost" onClick={loadUsers} disabled={loading}>
            {loading ? '↻ Loading...' : '↻ Refresh'}
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '16px' }}>
        {loading && users.length === 0 ? (
          <div style={{ color: 'var(--text-dim)' }}>Loading users...</div>
        ) : (
          <table className="table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Action</th>
                <th>Name</th>
                <th>Username</th>
                <th>Profile</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.Id}>
                  <td style={{ width: '100px' }}>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => loginAs(u.Id)}
                      title="Log in as this user (requires Admin permission)"
                    >
                      Log In As ↗
                    </button>
                  </td>
                  <td style={{ fontWeight: 600 }}>{u.Name}</td>
                  <td style={{ color: 'var(--text-dim)' }}>{u.Username}</td>
                  <td>{u.Profile?.Name || '—'}</td>
                  <td>{u.UserRole?.Name || '—'}</td>
                </tr>
              ))}
              {filtered.length === 0 && !loading && (
                <tr>
                  <td
                    colSpan="5"
                    style={{ textAlign: 'center', color: 'var(--text-dim)', padding: '24px' }}
                  >
                    No users found matching "{search}"
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
