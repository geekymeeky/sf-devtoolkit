// @ts-check
// Finding records from ⌘K: one SOSL search across the objects people look up most, by
// anything searchable (a name, an email, a phone number, a case subject).

/** SOSL reserved characters, escaped with a backslash inside FIND {…}. */
const SOSL_RESERVED = /[?&|!{}[\]()^~*:\\"'+-]/g;

/** @param {string} term */
export function escapeSosl(term) {
  return String(term || '')
    .trim()
    .replace(SOSL_RESERVED, c => `\\${c}`);
}

/** Object → fields shown for it, in the order searched. Name-less objects show what identifies them. */
const RETURNING = [
  ['Account', 'Id, Name, Type, Industry'],
  ['Contact', 'Id, Name, Email, Account.Name'],
  ['Lead', 'Id, Name, Company, Email, Status'],
  ['Opportunity', 'Id, Name, StageName, Amount, CloseDate'],
  ['Case', 'Id, CaseNumber, Subject, Status'],
  ['User', 'Id, Name, Username, IsActive'],
];

/**
 * SOSL that finds records whose searchable fields match `term`. Only objects the org has (when
 * its object list is known) are included, so a missing one doesn't fail the search.
 * @param {string} term
 * @param {string[]} [orgObjects]  names of the org's objects; empty or missing means "assume all"
 */
export function nameSearchSosl(term, orgObjects = []) {
  const known = new Set(orgObjects);
  const parts = RETURNING.filter(([o]) => !known.size || known.has(o)).map(
    ([o, f]) => `${o}(${f})`
  );
  return `FIND {${escapeSosl(term)}} IN ALL FIELDS RETURNING ${parts.join(', ')} LIMIT 50`;
}
