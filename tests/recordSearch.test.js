import { describe, it, expect } from 'vitest';
import { escapeSosl, nameSearchSosl } from '../src/lib/recordSearch.js';
import { recordLookup, canAutoRun } from '../src/app/panels/query/shared.js';

const OBJECTS = [
  { name: 'Account', keyPrefix: '001' },
  { name: 'Contact', keyPrefix: '003' },
  { name: 'Invoice__c', keyPrefix: 'a01' },
];

describe('finding records', () => {
  it('maps a 15 or 18 character Id to its object', () => {
    expect(recordLookup('0035g00000AbCdE', OBJECTS)).toEqual({
      object: 'Contact',
      soql: "SELECT FIELDS(ALL) FROM Contact WHERE Id = '0035g00000AbCdE' LIMIT 1",
    });
    expect(recordLookup(' a015g00000AbCdEAAZ ', OBJECTS).object).toBe('Invoice__c');
  });

  it('ignores text that is not an Id, and unknown prefixes', () => {
    expect(recordLookup('Globex', OBJECTS)).toBeNull();
    expect(recordLookup("001' OR Name != '", OBJECTS)).toBeNull();
    expect(recordLookup('0065g00000AbCdE', OBJECTS)).toBeNull();
    expect(recordLookup('0015g00000AbCdE', null)).toBeNull();
  });

  it('escapes SOSL reserved characters', () => {
    expect(escapeSosl(" O'Brien & Co {test}* ")).toBe("O\\'Brien \\& Co \\{test\\}\\*");
  });

  it('searches name fields of the objects the org has', () => {
    const sosl = nameSearchSosl('Globex', ['Account', 'Contact', 'User']);
    expect(sosl).toBe(
      'FIND {Globex} IN NAME FIELDS RETURNING Account(Id, Name, Type, Industry), Contact(Id, Name, Email, Account.Name), User(Id, Name, Username, IsActive) LIMIT 50'
    );
    expect(nameSearchSosl('x')).toContain('Case(Id, CaseNumber, Subject, Status)');
  });

  it('runs handed-over reads only, and never with :binds to fill', () => {
    expect(canAutoRun('SELECT Id FROM Account')).toBe(true);
    expect(canAutoRun('  find {x} in name fields')).toBe(true);
    expect(canAutoRun('SELECT Id FROM Account WHERE Name = :name')).toBe(false);
    expect(canAutoRun("SELECT Id FROM Account WHERE Name = ':notabind'")).toBe(true);
    expect(canAutoRun('DELETE FROM Account')).toBe(false);
  });
});
