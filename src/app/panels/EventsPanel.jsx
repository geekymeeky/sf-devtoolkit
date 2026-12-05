// Event monitor: subscribe to a Platform Event, Change Data Capture or PushTopic channel and watch
// messages arrive; publish a test Platform Event (guarded and logged like any write).
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { getDescribe } from '../../lib/describeCache.js';
import { channelFor, subscribe, topicChannel, PUSH_TOPIC_SOQL } from '../../lib/cometd.js';
import { CodeArea } from '../editor/CodeArea.jsx';

const MAX_MESSAGES = 500;

/** Example payload from an event's createable custom fields. */
function samplePayload(describe) {
  const out = {};
  for (const f of describe?.fields || []) {
    if (!f.createable || !/__c$/.test(f.name)) continue;
    out[f.name] =
      f.type === 'boolean'
        ? false
        : ['double', 'currency', 'int', 'percent'].includes(f.type)
          ? 0
          : f.type === 'date'
            ? new Date().toISOString().slice(0, 10)
            : '';
  }
  return JSON.stringify(out, null, 2);
}

export function EventsPanel() {
  const { getActiveOrg, toast, navigate, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);
  const [events, setEvents] = useState([]); // platform events (__e)
  const [cdc, setCdc] = useState([]); // change events
  const [topics, setTopics] = useState([]); // active PushTopics
  const [channel, setChannel] = useState('');
  const [replay, setReplay] = useState(-1);
  const [status, setStatus] = useState('idle');
  const [messages, setMessages] = useState([]);
  const [filter, setFilter] = useState('');
  const [pubEvent, setPubEvent] = useState('');
  const [payload, setPayload] = useState('{}');
  const sub = useRef(null);

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (!o) return;
      sfClient
        .describeGlobal(o)
        .then(r => {
          const names = (r.sobjects || []).map(s => s.name);
          const pe = names.filter(n => /__e$/.test(n)).sort();
          setEvents(pe);
          setCdc(names.filter(n => /ChangeEvent$/.test(n)).sort());
          setChannel(pe[0] ? channelFor(pe[0]) : '/data/ChangeEvents');
          setPubEvent(pe[0] || '');
        })
        .catch(e => toast(`Couldn't list events: ${e.message}`, 'error'));
      // PushTopics are optional (legacy streaming); ignore errors such as missing access.
      sfClient
        .query(o, PUSH_TOPIC_SOQL)
        .then(r => setTopics(r.records || []))
        .catch(() => setTopics([]));
    });
    return () => sub.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!org || !pubEvent) return;
    getDescribe(org, pubEvent)
      .then(({ data }) => setPayload(samplePayload(data)))
      .catch(() => setPayload('{}'));
  }, [org, pubEvent]);

  const start = async () => {
    await sub.current?.stop();
    const apiVersion = await sfClient.apiVersion(org);
    sub.current = subscribe(org, channel, {
      replayId: replay,
      apiVersion,
      onEvent: e => setMessages(prev => [e, ...prev].slice(0, MAX_MESSAGES)),
      onStatus: (s, detail) => {
        setStatus(s);
        if (s === 'error') toast(`Stream stopped: ${detail}`, 'error');
      },
    });
  };

  const stop = async () => {
    await sub.current?.stop();
    sub.current = null;
  };

  const publish = async () => {
    let body;
    try {
      body = JSON.parse(payload || '{}');
    } catch (e) {
      toast(`The payload isn't valid JSON: ${e.message}`, 'error');
      return;
    }
    const ok = await confirmWrite({
      org,
      title: `Publish a ${pubEvent} event?`,
      summary: 'Subscribers in the org (triggers, flows, integrations) will receive it.',
      detail: JSON.stringify(body, null, 2).slice(0, 2000),
      actionLabel: 'Publish',
    });
    if (!ok) return;
    try {
      const res = await sfClient.authedFetch(
        org,
        await sfClient.dataPath(`/sobjects/${pubEvent}`),
        {
          method: 'POST',
          body,
          audit: {
            kind: 'publish',
            objectName: pubEvent,
            summary: `Published a ${pubEvent} event`,
          },
        }
      );
      toast(
        res?.success === false
          ? `Publish failed: ${res.errors?.[0]?.message}`
          : `Published ${pubEvent}.`,
        res?.success === false ? 'error' : 'success'
      );
    } catch (e) {
      toast(`Publish failed: ${e.message}`, 'error');
    }
  };

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to monitor its events.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const live = status === 'subscribed' || status === 'connecting';
  const q = filter.toLowerCase();
  const shown = q
    ? messages.filter(m => JSON.stringify(m.payload).toLowerCase().includes(q))
    : messages;

  return (
    <div className="sec-panel">
      <div className="sec-head">
        <h2>Event monitor</h2>
        <span className={`ev-status ${status}`} role="status" aria-live="polite">
          <span className="ev-dot" aria-hidden="true" />
          {status === 'subscribed'
            ? `Listening on ${channel}`
            : status === 'connecting'
              ? 'Connecting…'
              : status === 'error'
                ? 'Stopped (error)'
                : 'Not listening'}
        </span>
      </div>
      <div className="ev-body">
        <section className="ev-stream" aria-label="Stream">
          <div className="tests-toolbar">
            <label className="sr-only" htmlFor="ev-channel">
              Channel
            </label>
            <select
              id="ev-channel"
              className="input"
              value={channel}
              onChange={e => setChannel(e.target.value)}
              disabled={live}
            >
              {events.length > 0 && (
                <optgroup label="Platform events">
                  {events.map(n => (
                    <option key={n} value={channelFor(n)}>
                      {channelFor(n)}
                    </option>
                  ))}
                </optgroup>
              )}
              {topics.length > 0 && (
                <optgroup label="PushTopics">
                  {topics.map(t => (
                    <option key={t.Id} value={topicChannel(t.Name)} title={t.Query}>
                      {topicChannel(t.Name)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Change Data Capture">
                <option value="/data/ChangeEvents">
                  /data/ChangeEvents (all selected objects)
                </option>
                {cdc.map(n => (
                  <option key={n} value={channelFor(n)}>
                    {channelFor(n)}
                  </option>
                ))}
              </optgroup>
            </select>
            <label className="sr-only" htmlFor="ev-replay">
              Start from
            </label>
            <select
              id="ev-replay"
              className="input"
              value={replay}
              onChange={e => setReplay(Number(e.target.value))}
              disabled={live}
            >
              <option value={-1}>New events only</option>
              <option value={-2}>All retained events (72 h)</option>
            </select>
            {live ? (
              <button className="btn" onClick={stop}>
                Stop
              </button>
            ) : (
              <button className="btn btn-primary" onClick={start} disabled={!channel}>
                <Icon name="radio" size={13} /> Subscribe
              </button>
            )}
            <input
              className="input"
              placeholder="Filter messages…"
              aria-label="Filter messages"
              value={filter}
              onChange={e => setFilter(e.target.value)}
            />
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setMessages([])}
              disabled={!messages.length}
            >
              Clear
            </button>
          </div>
          <div className="tests-results">
            {shown.length === 0 && (
              <div className="tests-empty">
                {live
                  ? 'Waiting for events…'
                  : 'Subscribe to a channel to see events as they arrive.'}
              </div>
            )}
            {shown.map((m, i) => (
              <article key={`${m.replayId}-${m.receivedAt}-${i}`} className="ev-msg">
                <header>
                  <span className="mono">{m.channel}</span>
                  <span className="sec-dim">replay {m.replayId ?? '—'}</span>
                  <span className="sec-dim">{new Date(m.receivedAt).toLocaleTimeString()}</span>
                </header>
                <pre className="mono">{JSON.stringify(m.payload, null, 2)}</pre>
              </article>
            ))}
          </div>
        </section>

        <section className="schema-usage ev-publish" aria-label="Publish a test event">
          <h3>Publish a test event</h3>
          {events.length === 0 ? (
            <p className="sec-note">This org has no Platform Events (objects ending in __e).</p>
          ) : (
            <>
              <label className="sec-field" style={{ marginTop: 10 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>Event</span>
                <select
                  className="input"
                  value={pubEvent}
                  onChange={e => setPubEvent(e.target.value)}
                >
                  {events.map(n => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ev-editor">
                <CodeArea
                  lang="json"
                  ariaLabel="Event payload"
                  value={payload}
                  onChange={e => setPayload(e.target.value)}
                  lineNumbers={false}
                  className="ce-rest"
                />
              </div>
              <button className="btn btn-primary" onClick={publish}>
                Publish
              </button>
              <p className="sec-note">
                Publishing is a write: it's refused on read-only orgs, needs the org name on
                production, and is logged in the Change log.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
