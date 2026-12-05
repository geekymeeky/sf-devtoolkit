// Top-bar meter for the org's daily API requests, kept live from response headers.
import React, { useEffect, useState } from 'react';
import * as sfClient from '../lib/sfClient.js';

export function ApiMeter({ org }) {
  const [apiUsage, setApiUsage] = useState(null); // { used, max, pct, mine }
  useEffect(() => {
    if (!org) {
      setApiUsage(null);
      return;
    }
    let active = true;
    sfClient
      .getLimits(org)
      .then(limits => {
        const dr = limits?.DailyApiRequests;
        if (!active) return;
        if (!dr?.Max) return setApiUsage(null);
        const used = dr.Max - dr.Remaining;
        setApiUsage(u => ({
          mine: u?.mine || 0,
          used,
          max: dr.Max,
          pct: Math.round((used / dr.Max) * 100),
        }));
      })
      .catch(() => active && setApiUsage(null));
    // Every API response reports the org's usage (Sforce-Limit-Info); keep the meter live
    // without polling /limits, and count the calls DevToolkit itself made today.
    const off = sfClient.onApiUsage((orgId, u) => {
      if (!active || orgId !== org.id || !u.max) return;
      setApiUsage({
        used: u.used,
        max: u.max,
        mine: u.mine,
        pct: Math.round((u.used / u.max) * 100),
      });
    });
    return () => {
      active = false;
      off();
    };
  }, [org]);

  if (!apiUsage) return null;
  return (
    <span
      className={`api-meter ${apiUsage.pct >= 75 ? 'warn' : ''}`}
      title={`Daily API requests: ${apiUsage.used.toLocaleString()} of ${apiUsage.max.toLocaleString()} used${apiUsage.mine ? ` · ${apiUsage.mine.toLocaleString()} by DevToolkit this session` : ''}`}
    >
      API
      <span className="api-meter-bar">
        <span className="api-meter-fill" style={{ width: `${Math.min(100, apiUsage.pct)}%` }} />
      </span>
      {apiUsage.pct}%
    </span>
  );
}
