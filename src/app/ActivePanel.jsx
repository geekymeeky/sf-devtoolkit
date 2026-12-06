// The panel for the current route. Query is the default route, so it ships with the app;
// the rest load the first time they're opened, which keeps startup parsing small.
import React, { Suspense, lazy } from 'react';
import { QueryPanel } from './panels/QueryPanel.jsx';

const named = (load, name) => lazy(() => load().then(m => ({ default: m[name] })));
const OrgsPanel = named(() => import('./panels/OrgsPanel.jsx'), 'OrgsPanel');
const MetadataPanel = named(() => import('./panels/MetadataPanel.jsx'), 'MetadataPanel');
const RestPanel = named(() => import('./panels/RestPanel.jsx'), 'RestPanel');
const ImportPanel = named(() => import('./panels/ImportPanel.jsx'), 'ImportPanel');
const LogsPanel = named(() => import('./panels/LogsPanel.jsx'), 'LogsPanel');
const ChangesPanel = named(() => import('./panels/ChangesPanel.jsx'), 'ChangesPanel');
const SavedPanel = named(() => import('./panels/SavedPanel.jsx'), 'SavedPanel');
const SettingsPanel = named(() => import('./panels/SettingsPanel.jsx'), 'SettingsPanel');
const UsersPanel = named(() => import('./panels/UsersPanel.jsx'), 'UsersPanel');
const TestsPanel = named(() => import('./panels/TestsPanel.jsx'), 'TestsPanel');
const SecurityPanel = named(() => import('./panels/SecurityPanel.jsx'), 'SecurityPanel');
const SchemaPanel = named(() => import('./panels/SchemaPanel.jsx'), 'SchemaPanel');
const FlowsPanel = named(() => import('./panels/FlowsPanel.jsx'), 'FlowsPanel');
const EventsPanel = named(() => import('./panels/EventsPanel.jsx'), 'EventsPanel');
const CodePanel = named(() => import('./panels/CodePanel.jsx'), 'CodePanel');
const LimitsPanel = named(() => import('./panels/LimitsPanel.jsx'), 'LimitsPanel');
const ReleasePanel = named(() => import('./panels/ReleasePanel.jsx'), 'ReleasePanel');

function PanelLoading() {
  return (
    <div className="panel-loading" role="status" aria-live="polite">
      Loading…
    </div>
  );
}

function Panel({ route, param, orgId }) {
  switch (route) {
    case 'query':
      return <QueryPanel key={orgId} />;
    case 'rest':
      return <RestPanel key={orgId} />;
    case 'metadata':
      return <MetadataPanel key={orgId} param={param} />;
    case 'import':
      return <ImportPanel key={`${orgId}|${param || ''}`} param={param} />;
    case 'saved':
      return <SavedPanel />;
    case 'orgs':
      return <OrgsPanel param={param} />;
    case 'users':
      return <UsersPanel />;
    case 'logs':
      return <LogsPanel key={`${orgId}|${param || ''}`} param={param} />;
    case 'settings':
      return <SettingsPanel />;
    case 'changes':
      return <ChangesPanel key={orgId} />;
    case 'tests':
      return <TestsPanel key={`${orgId}|${param || ''}`} param={param} />;
    case 'security':
      return <SecurityPanel key={`${orgId}|${param || ''}`} param={param} />;
    case 'flows':
      return <FlowsPanel key={orgId} />;
    case 'events':
      return <EventsPanel key={orgId} />;
    case 'code':
      return <CodePanel key={orgId} param={param} />;
    case 'limits':
      return <LimitsPanel key={orgId} />;
    case 'release':
      return <ReleasePanel />;
    case 'schema':
      return <SchemaPanel key={`${orgId}|${param || ''}`} param={param} />;
    default:
      return <QueryPanel key={orgId} />;
  }
}

export function ActivePanel(props) {
  return (
    <Suspense fallback={<PanelLoading />}>
      <Panel {...props} />
    </Suspense>
  );
}
