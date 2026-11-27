import { describe, it, expect } from 'vitest';
import {
  redact,
  shouldRedact,
  compactDescribe,
  summarizeAnalysis,
  buildSoqlRequest,
  buildLogExplainRequest,
  buildApexTestRequest,
  extractCode,
  approxTokens,
} from '../src/lib/ai.js';

describe('redaction', () => {
  it('removes quoted values, record Ids, emails and long numbers', () => {
    const out = redact("SELECT Id FROM Contact WHERE AccountId = '0015g00000AbCdEAAV' AND Email = 'a@b.co' -- 0015g00000AbCdE ada@acme.com 123456");
    expect(out).toBe("SELECT Id FROM Contact WHERE AccountId = '<value>' AND Email = '<value>' -- <id> <email> <number>");
  });
  it('keeps identifiers that only look long', () => {
    expect(redact('AccountServiceTest line 12')).toBe('AccountServiceTest line 12');
  });
  it('defaults to redacting production', () => {
    expect(shouldRedact('production', { env: 'production' })).toBe(true);
    expect(shouldRedact('production', { env: 'sandbox' })).toBe(false);
    expect(shouldRedact('always', { env: 'sandbox' })).toBe(true);
    expect(shouldRedact('never', { env: 'production' })).toBe(false);
  });
});

const describeAccount = {
  name: 'Account',
  label: 'Account',
  fields: [
    { name: 'Name', label: 'Account Name', type: 'string' },
    { name: 'Industry', label: 'Industry', type: 'picklist', picklistValues: [{ value: 'Tech', active: true }, { value: 'Old', active: false }] },
    { name: 'OwnerId', label: 'Owner ID', type: 'reference', referenceTo: ['User'], relationshipName: 'Owner' },
  ],
  childRelationships: [{ childSObject: 'Contact', field: 'AccountId', relationshipName: 'Contacts' }],
};

describe('context', () => {
  it('describes objects compactly', () => {
    const text = compactDescribe(describeAccount);
    expect(text).toContain('- Industry: picklist, values: Tech');
    expect(text).not.toContain('Old');
    expect(text).toContain('references User via Owner');
    expect(text).toContain('- Contacts: Contact.AccountId');
  });
  const analysis = {
    durationMs: 30,
    counts: { soql: 2, dml: 1, errors: 1, debug: 1 },
    errors: [{ atMs: 22, line: 12, message: "NullPointerException near 'Acme'" }],
    limits: { 'Number of SOQL queries': { used: 2, max: 100 } },
    repeated: [{ count: 2, lines: [5], query: 'SELECT Id FROM Contact WHERE AccountId = ?' }],
    soql: [{ ms: 3, rows: 7, line: 5, query: "SELECT Id FROM Contact WHERE AccountId = '001B'" }],
    dml: [{ op: 'Update', ms: 10, line: 9 }],
    debug: [{ line: 8, message: 'secret customer note' }],
  };
  it('summarizes a log without raw values when redacting', () => {
    const s = summarizeAnalysis(analysis);
    expect(s).toContain("'<value>'");
    expect(s).toContain('2× (lines 5)');
    expect(s).not.toContain('secret customer note');
    expect(s).toContain('Debug statements: 1 (contents not sent)');
    expect(summarizeAnalysis(analysis, { redactValues: false })).toContain('secret customer note');
  });
});

describe('requests', () => {
  it('builds a structured SOQL request on the chosen model', () => {
    const r = buildSoqlRequest({ question: 'tech accounts', describes: [describeAccount] });
    expect(r.model).toBe('claude-opus-5-5');
    expect(r.output_config.format.schema.required).toEqual(['soql', 'explanation']);
    expect(r.messages[0].content).toContain('Question: tech accounts');
    expect(buildSoqlRequest({ question: 'x', describes: [], model: 'claude-haiku-5-5' }).model).toBe('claude-haiku-5-5');
  });
  it('builds log and test requests', () => {
    expect(buildLogExplainRequest({ analysis: { durationMs: 1, counts: { soql: 0, dml: 0, errors: 0 }, errors: [] } }).messages[0].content).toContain('Duration: 1 ms');
    const t = buildApexTestRequest({ className: 'A', body: 'public class A {}', uncoveredLines: [3, 4] });
    expect(t.messages[0].content).toContain('Lines not covered today: 3, 4');
    expect(t.output_config.effort).toBe('high');
    expect(approxTokens(t)).toBeGreaterThan(10);
  });
  it('extracts the code block from a reply', () => {
    expect(extractCode('Here:\n```apex\n@isTest class T {}\n```\nNotes')).toBe('@isTest class T {}');
    expect(extractCode('plain')).toBe('plain');
  });
});
