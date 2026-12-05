// A very small Bayeux/CometD long-polling client for Salesforce streaming (Platform
// Events and Change Data Capture). No library: handshake, subscribe with a replay id,
// a connect loop that follows the server's advice, and disconnect.
import { authedFetch } from './sfClient.js';

/** Channel for an event or change-event object name. */
export function channelFor(name) {
  if (!name) return '';
  if (name.startsWith('/')) return name;
  if (name === 'ChangeEvents') return '/data/ChangeEvents';
  if (/__e$/.test(name)) return `/event/${name}`;
  if (/ChangeEvent$/.test(name)) return `/data/${name}`;
  return `/event/${name}`;
}

/** Channel for a PushTopic by name. */
export const topicChannel = name => `/topic/${name}`;

/** PushTopics worth listing: active ones, by name. */
export const PUSH_TOPIC_SOQL =
  'SELECT Id, Name, Query, ApiVersion, NotifyForOperationCreate, NotifyForOperationUpdate, NotifyForOperationDelete FROM PushTopic WHERE IsActive = true ORDER BY Name';

export function handshakeMessage() {
  return [
    {
      channel: '/meta/handshake',
      version: '1.0',
      minimumVersion: '1.0',
      supportedConnectionTypes: ['long-polling'],
      ext: { replay: true },
    },
  ];
}

export function subscribeMessage(clientId, channel, replayId = -1) {
  return [
    {
      channel: '/meta/subscribe',
      clientId,
      subscription: channel,
      ext: { replay: { [channel]: replayId } },
    },
  ];
}

export const connectMessage = clientId => [
  { channel: '/meta/connect', clientId, connectionType: 'long-polling' },
];

/** Pure: split a /meta/connect response into events, advice and errors. */
export function parseConnectResponse(messages) {
  const events = [];
  let advice = null;
  let error = null;
  for (const m of messages || []) {
    if (m.channel === '/meta/connect') {
      if (m.advice) advice = m.advice;
      if (m.successful === false) error = m.error || 'connect failed';
    } else if (m.channel && !m.channel.startsWith('/meta/')) {
      events.push({
        channel: m.channel,
        replayId: m.data?.event?.replayId ?? null,
        // Platform events and CDC carry `payload`; PushTopic messages carry `sobject`.
        payload:
          m.data?.payload ??
          (m.data?.sobject ? { _event: m.data.event?.type, ...m.data.sobject } : (m.data ?? null)),
        receivedAt: Date.now(),
      });
    }
  }
  return { events, advice, error };
}

/**
 * Subscribe to one channel and call onEvent for each message until stop() is called.
 * @returns {{stop: () => Promise<void>, done: Promise<void>}}
 */
export function subscribe(
  org,
  channel,
  { replayId = -1, apiVersion = '66.0', onEvent, onStatus } = {}
) {
  const ctrl = new AbortController();
  const path = `/cometd/${String(apiVersion).replace(/^v/, '')}`;
  let clientId = null;
  let stopped = false;
  const post = async body => {
    const res = await authedFetch(org, path, {
      method: 'POST',
      body,
      raw: true,
      mutating: false, // reading a stream
      credentials: 'include', // the streaming servers pin a session with a cookie
      signal: ctrl.signal,
      retries: 0,
    });
    if (!res.ok) throw new Error(`Streaming request failed (${res.status})`);
    return res.json();
  };
  const handshake = async () => {
    const [hs] = await post(handshakeMessage());
    if (!hs?.successful) throw new Error(hs?.error || 'Handshake failed');
    clientId = hs.clientId;
    const [sub] = await post(subscribeMessage(clientId, channel, replayId));
    if (!sub?.successful) throw new Error(sub?.error || `Could not subscribe to ${channel}`);
    onStatus?.('subscribed');
  };

  const done = (async () => {
    try {
      onStatus?.('connecting');
      await handshake();
      while (!stopped) {
        const { events, advice, error } = parseConnectResponse(
          await post(connectMessage(clientId))
        );
        events.forEach(e => onEvent?.(e));
        if (advice?.reconnect === 'none') throw new Error('The server closed the stream.');
        if (advice?.reconnect === 'handshake' || error) {
          await new Promise(r => setTimeout(r, Math.min(advice?.interval || 1000, 10000)));
          await handshake();
        }
      }
    } catch (e) {
      if (!stopped && e?.name !== 'AbortError') onStatus?.('error', e.message);
    } finally {
      onStatus?.('stopped');
    }
  })();

  return {
    done,
    stop: async () => {
      stopped = true;
      if (clientId) {
        await authedFetch(org, path, {
          method: 'POST',
          body: [{ channel: '/meta/disconnect', clientId }],
          raw: true,
          mutating: false,
          credentials: 'include',
          retries: 0,
        }).catch(() => {});
      }
      ctrl.abort();
    },
  };
}
