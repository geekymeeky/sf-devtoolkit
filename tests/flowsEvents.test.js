import { describe, it, expect } from 'vitest';
import { groupFlowVersions, deletableVersions } from '../src/lib/flows.js';
import { channelFor, subscribeMessage, parseConnectResponse, handshakeMessage } from '../src/lib/cometd.js';

const v = (version, extra = {}) => ({ id: `v${version}`, version, active: false, latest: false, ...extra });

describe('flow versions', () => {
  it('only offers inactive versions older than the active one', () => {
    const vs = [v(5, { latest: true }), v(4, { active: true }), v(3), v(2), v(1)];
    expect(deletableVersions(vs).map(x => x.version)).toEqual([3, 2, 1]);
    expect(deletableVersions(vs, 1).map(x => x.version)).toEqual([2, 1]);
  });
  it('without an active version, keeps the latest and offers older ones', () => {
    expect(deletableVersions([v(3, { latest: true }), v(2), v(1)]).map(x => x.version)).toEqual([2, 1]);
  });
  it('groups versions under definitions, newest first', () => {
    const flows = groupFlowVersions(
      [{ Id: 'd1', DeveloperName: 'F', MasterLabel: 'Flow F', ActiveVersionId: 'a2', LatestVersionId: 'a3' }],
      [
        { Id: 'a1', DefinitionId: 'd1', VersionNumber: 1, Status: 'Obsolete' },
        { Id: 'a3', DefinitionId: 'd1', VersionNumber: 3, Status: 'Draft' },
        { Id: 'a2', DefinitionId: 'd1', VersionNumber: 2, Status: 'Active' },
        { Id: 'x', DefinitionId: 'other', VersionNumber: 1, Status: 'Active' },
      ]
    );
    expect(flows).toHaveLength(1);
    expect(flows[0].versions.map(x => x.version)).toEqual([3, 2, 1]);
    expect(flows[0].activeVersion).toBe(2);
    expect(flows[0].deletable.map(x => x.id)).toEqual(['a1']);
  });
});

describe('cometd', () => {
  it('maps object names to channels', () => {
    expect(channelFor('Order__e')).toBe('/event/Order__e');
    expect(channelFor('AccountChangeEvent')).toBe('/data/AccountChangeEvent');
    expect(channelFor('ChangeEvents')).toBe('/data/ChangeEvents');
    expect(channelFor('/topic/X')).toBe('/topic/X');
  });
  it('builds handshake and subscribe messages with replay', () => {
    expect(handshakeMessage()[0].ext).toEqual({ replay: true });
    expect(subscribeMessage('c', '/event/A__e', -2)[0]).toEqual({
      channel: '/meta/subscribe',
      clientId: 'c',
      subscription: '/event/A__e',
      ext: { replay: { '/event/A__e': -2 } },
    });
  });
  it('splits connect responses into events and advice', () => {
    const r = parseConnectResponse([
      { channel: '/meta/connect', successful: true, advice: { reconnect: 'retry' } },
      { channel: '/event/A__e', data: { event: { replayId: 7 }, payload: { X__c: 1 } } },
    ]);
    expect(r.advice).toEqual({ reconnect: 'retry' });
    expect(r.events).toMatchObject([{ channel: '/event/A__e', replayId: 7, payload: { X__c: 1 } }]);
    expect(parseConnectResponse([{ channel: '/meta/connect', successful: false, error: '403::Unknown client' }]).error).toBe('403::Unknown client');
  });
});
