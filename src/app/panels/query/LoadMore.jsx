// "Load next 2,000" and "Load all remaining" for paged query results.
import React from 'react';
import { Icon } from '../../icons.jsx';
import * as sfClient from '../../../lib/sfClient.js';

export function LoadMore({ tab, org, running, setRunning, updateTabState, toast }) {
  if (!tab.state.nextRecordsUrl) return null;
  const loadNext = async () => {
    setRunning(true);
    try {
      const page = await sfClient.queryMore(org, tab.state.nextRecordsUrl);
      updateTabState({
        records: [...tab.state.records, ...(page.records || [])],
        nextRecordsUrl: page.nextRecordsUrl || null,
      });
    } catch (e) {
      toast(e.message || 'Failed to load more.', 'error');
    }
    setRunning(false);
  };
  const loadAll = async () => {
    setRunning(true);
    let guard = 0;
    let currentUrl = tab.state.nextRecordsUrl;
    let acc = [...tab.state.records];
    try {
      while (currentUrl && guard < 25) {
        const page = await sfClient.queryMore(org, currentUrl);
        acc = acc.concat(page.records || []);
        currentUrl = page.nextRecordsUrl || null;
        guard++;
      }
    } catch (e) {
      toast(e.message || 'Failed to load more.', 'error');
    }
    updateTabState({ records: acc, nextRecordsUrl: currentUrl });
    if (currentUrl)
      toast('Reached safety limit of 50,000 rows. Click again to load more.', 'warning');
    setRunning(false);
  };
  return (
    <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
      <button className="btn btn-sm" disabled={running} onClick={loadNext}>
        Load next 2,000 <Icon name="arrowRight" size={12} />
      </button>
      <button className="btn btn-sm btn-ghost" disabled={running} onClick={loadAll}>
        Load all remaining
      </button>
    </div>
  );
}
