// Flow tools: list flows and their versions, delete old inactive versions (guarded and
// audited through authedFetch), and show paused or failed interviews.
import { authedFetch, dataPath, query } from './sfClient.js';

const toolingQuery = async (org, soql) => {
  let page = await authedFetch(org, await dataPath(`/tooling/query?q=${encodeURIComponent(soql)}`));
  let records = page.records || [];
  while (page.nextRecordsUrl) {
    page = await authedFetch(org, page.nextRecordsUrl);
    records = records.concat(page.records || []);
  }
  return records;
};

export async function listFlows(org) {
  const [defs, versions] = await Promise.all([
    toolingQuery(
      org,
      'SELECT Id, DeveloperName, MasterLabel, ActiveVersionId, LatestVersionId FROM FlowDefinition'
    ),
    toolingQuery(
      org,
      'SELECT Id, DefinitionId, VersionNumber, Status, MasterLabel, ProcessType, LastModifiedDate, LastModifiedBy.Name FROM Flow'
    ),
  ]);
  return groupFlowVersions(defs, versions);
}

/** Pure: flows with their versions (newest first) and which old versions can go. */
export function groupFlowVersions(defs, versions) {
  return defs
    .map(d => {
      const vs = versions
        .filter(v => v.DefinitionId === d.Id)
        .map(v => ({
          id: v.Id,
          version: v.VersionNumber,
          status: v.Status,
          label: v.MasterLabel,
          type: v.ProcessType,
          modified: v.LastModifiedDate,
          modifiedBy: v.LastModifiedBy?.Name || '',
          active: v.Id === d.ActiveVersionId || v.Status === 'Active',
          latest: v.Id === d.LatestVersionId,
        }))
        .sort((a, b) => b.version - a.version);
      return {
        id: d.Id,
        name: d.DeveloperName,
        label: d.MasterLabel || d.DeveloperName,
        type: vs[0]?.type || '',
        activeVersion: vs.find(v => v.active)?.version ?? null,
        versions: vs,
        deletable: deletableVersions(vs),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Old versions that are safe to delete: not active, not the latest, and older than the
 * active version (or than the latest one, when nothing is active).
 * @param {number} keep  extra recent inactive versions to keep
 */
export function deletableVersions(versions, keep = 0) {
  const pivot =
    versions.find(v => v.active)?.version ?? versions.find(v => v.latest)?.version ?? Infinity;
  return versions.filter(v => !v.active && !v.latest && v.version < pivot).slice(keep);
}

/** Delete flow versions one by one. Returns per-version results. */
export async function deleteFlowVersions(org, versions, flowName) {
  const out = [];
  for (const v of versions) {
    try {
      await authedFetch(org, await dataPath(`/tooling/sobjects/Flow/${v.id}`), {
        method: 'DELETE',
        audit: {
          kind: 'flow-delete',
          objectName: 'Flow',
          summary: `Deleted ${flowName} version ${v.version}`,
        },
      });
      out.push({ ...v, ok: true });
    } catch (e) {
      out.push({ ...v, ok: false, error: e.message });
    }
  }
  return out;
}

/** One flow version's metadata (the Tooling API returns Metadata for one row at a time). */
export async function getFlowMetadata(org, versionId) {
  const id = String(versionId).replace(/[^a-zA-Z0-9]/g, '');
  const [rec] = await toolingQuery(org, `SELECT Id, Metadata FROM Flow WHERE Id = '${id}'`);
  if (!rec) throw new Error('Flow version not found.');
  return rec.Metadata;
}

/** Paused and failed flow interviews, newest first. */
export async function listInterviews(org) {
  const base =
    'SELECT Id, InterviewLabel, CurrentElement, PauseLabel, CreatedDate, CreatedBy.Name, InterviewStatus FROM FlowInterview ORDER BY CreatedDate DESC LIMIT 200';
  try {
    return (await query(org, base)).records || [];
  } catch {
    // InterviewStatus isn't available in older API versions.
    return (await query(org, base.replace(', InterviewStatus', ''))).records || [];
  }
}
