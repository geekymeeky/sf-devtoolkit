// Tooling API queries and the metadata type catalogue used by the Metadata panel.
import { authedFetch, apiVersion, describeGlobal } from '../sfClient.js';

// ---------- Tooling / Metadata API ----------
export async function executeToolingQuery(org, soql) {
  const v = await apiVersion(org);
  const q = encodeURIComponent(soql);
  return authedFetch(org, `/services/data/${v}/tooling/query/?q=${q}`);
}

export const METADATA_TYPES = [
  // Objects & Data
  { type: 'CustomObject', label: 'Objects', group: 'Data Model', query: null },
  {
    type: 'CustomField',
    label: 'Custom Fields',
    group: 'Data Model',
    query: 'SELECT Id, DeveloperName, NamespacePrefix, TableEnumOrId FROM CustomField',
  },
  {
    type: 'CustomMetadata',
    label: 'Custom Metadata',
    group: 'Data Model',
    query: null /* handled via sobjects describe */,
  },

  // Code
  {
    type: 'ApexClass',
    label: 'Apex Classes',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate, LastModifiedDate FROM ApexClass WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexTrigger',
    label: 'Apex Triggers',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate FROM ApexTrigger WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexPage',
    label: 'Visualforce Pages',
    group: 'Code',
    query: "SELECT Id, Name, NamespacePrefix FROM ApexPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexComponent',
    label: 'Visualforce Components',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ApexComponent WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'LightningComponentBundle',
    label: 'LWC (Lightning Web Components)',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM LightningComponentBundle WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'AuraDefinitionBundle',
    label: 'Aura Components',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM AuraDefinitionBundle WHERE ManageableState = 'unmanaged'",
  },

  // Automation
  {
    type: 'Flow',
    label: 'Flows',
    group: 'Automation',
    query: 'SELECT Id, DeveloperName, NamespacePrefix FROM FlowDefinition',
  },
  {
    type: 'ValidationRule',
    label: 'Validation Rules',
    group: 'Automation',
    query: 'SELECT Id, ValidationName, EntityDefinitionId FROM ValidationRule',
  },

  // UI
  {
    type: 'FlexiPage',
    label: 'Lightning Pages',
    group: 'UI',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM FlexiPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'Layout',
    label: 'Page Layouts',
    group: 'UI',
    query:
      "SELECT Id, Name, NamespacePrefix, TableEnumOrId FROM Layout WHERE ManageableState = 'unmanaged'",
  },
  { type: 'CustomTab', label: 'Custom Tabs', group: 'UI', query: null }, // Handled via global describe or custom query
  { type: 'CustomApplication', label: 'Apps', group: 'UI', query: null },

  // Config
  { type: 'Profile', label: 'Profiles', group: 'Security', query: 'SELECT Id, Name FROM Profile' },
  {
    type: 'PermissionSet',
    label: 'Permission Sets',
    group: 'Security',
    query: 'SELECT Id, Name, NamespacePrefix FROM PermissionSet WHERE IsOwnedByProfile = false',
  },
  {
    type: 'CustomLabel',
    label: 'Custom Labels',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ExternalString WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'StaticResource',
    label: 'Static Resources',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM StaticResource WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'EmailTemplate',
    label: 'Email Templates',
    group: 'Config',
    query: 'SELECT Id, Name, NamespacePrefix FROM EmailTemplate',
  },
];

export async function listMetadataItems(org, typeDef) {
  if (typeDef.query) {
    const res = await executeToolingQuery(org, typeDef.query);
    return res.records.map(r => ({
      id: r.Id,
      name: r.DeveloperName || r.Name || r.ValidationName,
      namespace: r.NamespacePrefix || null,
      parent: r.TableEnumOrId || r.EntityDefinitionId || null,
      createdDate: r.CreatedDate,
      lastModifiedDate: r.LastModifiedDate,
    }));
  } else if (typeDef.type === 'CustomObject' || typeDef.type === 'CustomMetadata') {
    // Handled by global describe in the UI level usually, but we can do it here:
    const data = await describeGlobal(org);
    const items = [];
    for (const obj of data.sobjects) {
      if (typeDef.type === 'CustomObject' && obj.custom && !obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomMetadata' && obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomObject' && !obj.custom) {
        // Standard objects
        items.push({ id: obj.name, name: obj.name, label: obj.label, isStandard: true });
      }
    }
    return items;
  }
  return [];
}
