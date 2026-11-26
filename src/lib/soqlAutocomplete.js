// src/lib/soqlAutocomplete.js
// A pragmatic, heuristic SOQL autocomplete — not a full parser. It looks backward
// from the cursor for the nearest clause keyword to decide what to suggest next.
// Good enough to be genuinely useful while staying entirely client-side and dependency-free.

const KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'ORDER BY',
  'GROUP BY',
  'LIMIT',
  'OFFSET',
  'IN',
  'NOT IN',
  'LIKE',
  'INCLUDES',
  'EXCLUDES',
  'NULL',
  'TRUE',
  'FALSE',
  'ASC',
  'DESC',
  'NULLS FIRST',
  'NULLS LAST',
  'WITH SECURITY_ENFORCED',
  'FOR VIEW',
  'FOR REFERENCE',
  'TODAY',
  'YESTERDAY',
  'THIS_WEEK',
  'LAST_WEEK',
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_YEAR',
  'LAST_YEAR',
  'LAST_N_DAYS:',
  'NEXT_N_DAYS:',
  'FIND',
  'RETURNING',
  'IN ALL FIELDS',
  'IN EMAIL FIELDS',
  'IN NAME FIELDS',
  'IN PHONE FIELDS',
  'IN SIDEBAR FIELDS',
  'USING SCOPE',
  'Delegated',
  'Everything',
  'Mine',
  'My_Territory',
  'My_Team_Territory',
  'Team',
  'TYPEOF',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
];

const AGGREGATE_FUNCS = [
  'COUNT()',
  'COUNT(',
  'SUM(',
  'AVG(',
  'MIN(',
  'MAX(',
  'DISTINCT',
  'convertTimezone(',
  'convertCurrency(',
  'FORMAT(',
  'DAY_ONLY(',
];

function lastWord(text) {
  const m = text.match(/[A-Za-z0-9_.]+$/);
  return m ? m[0] : '';
}

function lastMatchIndex(text, regex) {
  let lastIdx = -1;
  let m;
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
  while ((m = re.exec(text)) !== null) {
    lastIdx = m.index;
    if (m.index === re.lastIndex) re.lastIndex++; // guard against zero-width matches
  }
  return lastIdx;
}

// Strip out string literals so keywords inside them are ignored.
// Replaces strings with whitespace to preserve character indices if needed.
function stripStrings(text) {
  // Blank out complete string literals, and an unterminated one at the end (the user is
  // still typing inside it), so keywords inside strings don't change the context.
  return text.replace(/'[^'\\]*(?:\\.[^'\\]*)*(?:'|$)/g, m => ' '.repeat(m.length));
}

function findUnclosedParen(text) {
  let openParenCount = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ')') openParenCount++;
    else if (text[i] === '(') {
      if (openParenCount === 0) return i;
      openParenCount--;
    }
  }
  return -1;
}

function fuzzyFilterAndSort(items, typed, nameExtractor) {
  const typedLower = typed.toLowerCase();

  let filtered = items;
  if (typedLower) {
    filtered = items.filter(item => nameExtractor(item).toLowerCase().includes(typedLower));
  }

  return filtered.sort((a, b) => {
    const aName = nameExtractor(a).toLowerCase();
    const bName = nameExtractor(b).toLowerCase();

    if (typedLower) {
      const aExact = aName === typedLower;
      const bExact = bName === typedLower;
      if (aExact && !bExact) return -1;
      if (!aExact && bExact) return 1;

      const aStarts = aName.startsWith(typedLower);
      const bStarts = bName.startsWith(typedLower);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;

      if (aStarts && bStarts) {
        if (aName.length !== bName.length) return aName.length - bName.length;
      }
    }
    return aName.localeCompare(bName);
  });
}

/**
 * Determine the editing context just before the cursor.
 * Returns one of: 'object' | 'field' | 'keyword' | 'child_object' | 'sosl_object' | 'sosl_field'
 */
export function detectContext(textBeforeCursor) {
  const cleanText = stripStrings(textBeforeCursor);
  const upper = cleanText.toUpperCase();
  const parenIdx = findUnclosedParen(cleanText);

  // Detect SOSL
  if (/\bFIND\b/.test(upper) && !/\bSELECT\b/.test(upper.slice(0, upper.indexOf('FIND')))) {
    if (parenIdx !== -1) return 'sosl_field';
    const lastReturning = lastMatchIndex(upper, /\bRETURNING\b/g);
    if (lastReturning !== -1) return 'sosl_object';
    return 'keyword';
  }

  // Check if we are inside a subquery
  if (parenIdx !== -1) {
    const insideText = cleanText.slice(parenIdx + 1);
    if (/\bSELECT\b/i.test(insideText)) {
      // We are inside a subquery!
      const upperInside = insideText.toUpperCase();
      const lastFrom = lastMatchIndex(upperInside, /\bFROM\b/g);
      const lastSelect = lastMatchIndex(upperInside, /\bSELECT\b/g);
      const lastWhere = Math.max(
        lastMatchIndex(upperInside, /\bWHERE\b/g),
        lastMatchIndex(upperInside, /\bAND\b/g),
        lastMatchIndex(upperInside, /\bOR\b/g)
      );
      if (lastFrom > lastSelect && lastFrom === Math.max(lastFrom, lastWhere)) {
        return 'child_object';
      }
      if (lastSelect !== -1 && (lastFrom === -1 || lastSelect > lastFrom)) {
        return 'field';
      }
      return 'keyword';
    }
  }

  const lastFrom = lastMatchIndex(upper, /\bFROM\b/g);
  const lastSelect = lastMatchIndex(upper, /\bSELECT\b/g);
  const lastWhere = Math.max(
    lastMatchIndex(upper, /\bWHERE\b/g),
    lastMatchIndex(upper, /\bAND\b/g),
    lastMatchIndex(upper, /\bOR\b/g)
  );
  const lastOrderGroup = Math.max(
    lastMatchIndex(upper, /\bORDER\s+BY\b/g),
    lastMatchIndex(upper, /\bGROUP\s+BY\b/g)
  );

  // Typing the object name right after FROM
  if (lastFrom > lastSelect && lastFrom === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return 'object';
  }
  // Inside SELECT ... FROM
  if (lastSelect !== -1 && (lastFrom === -1 || lastSelect > lastFrom)) {
    return 'field';
  }
  // After WHERE/AND/OR or ORDER BY/GROUP BY
  if (lastWhere !== -1 && lastWhere === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return 'field';
  }
  if (lastOrderGroup !== -1 && lastOrderGroup === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return 'field';
  }
  return 'keyword';
}

/**
 * @param {string} fullText - entire editor contents
 * @param {number} cursorPos
 * @param {(name:string)=>object|null} describeLookup - sync lookup of a cached sobject describe by API name
 * @returns {{context:string, prefix:string, items:Array<{label:string, insert:string, detail?:string}>}}
 */
export function getSuggestions(fullText, cursorPos, describeLookup) {
  const before = fullText.slice(0, cursorPos);
  const word = lastWord(before);
  const context = detectContext(before);

  // Relationship traversal: "Account.Owner." -> suggest fields on the related User object
  const dotIdx = word.lastIndexOf('.');
  if (dotIdx > -1 && context === 'field') {
    let relPath = word.slice(0, dotIdx);
    const typed = word.slice(dotIdx + 1);

    const objectInfo = resolveCurrentObjectAndAlias(fullText);
    const objectName = objectInfo ? objectInfo.name : null;
    const alias = objectInfo ? objectInfo.alias : null;

    let baseObject = objectName;
    if (alias) {
      if (relPath.toLowerCase() === alias.toLowerCase()) {
        relPath = '';
      } else if (relPath.toLowerCase().startsWith(alias.toLowerCase() + '.')) {
        relPath = relPath.slice(alias.length + 1);
      }
    }

    const describe = baseObject && describeLookup(baseObject);
    let targetDescribe = describe;

    if (relPath && describe) {
      const relatedObject = resolveRelationship(describe, relPath, describeLookup);
      targetDescribe = relatedObject && describeLookup(relatedObject);
    }

    if (targetDescribe) {
      const items = fuzzyFilterAndSort(targetDescribe.fields, typed, f => f.name)
        .slice(0, 25)
        .map(f => ({
          label: f.name,
          insert: word.slice(0, dotIdx + 1) + f.name,
          detail: f.type,
          info: f.label,
        }));
      return { context: 'field', prefix: word, items };
    }
    return { context: 'field', prefix: word, items: [] };
  }

  if (context === 'object' || context === 'sosl_object') {
    const objects = describeLookup('__global__') || [];
    const objectItems = objects.map(o => ({ label: o.name, insert: o.name, detail: o.label }));

    const objectKeywords = [
      'WHERE',
      'ORDER BY',
      'GROUP BY',
      'LIMIT',
      'OFFSET',
      'WITH SECURITY_ENFORCED',
      'FOR VIEW',
      'FOR REFERENCE',
    ];
    const kwItems = objectKeywords.map(k => ({ label: k, insert: k, detail: 'keyword' }));

    const combined = [...objectItems, ...kwItems];
    const items = fuzzyFilterAndSort(combined, word, s => s.label).slice(0, 30);
    return { context, prefix: word, items };
  }

  if (context === 'child_object') {
    const objectName = resolveCurrentObject(fullText);
    const describe = objectName && describeLookup(objectName);
    if (describe && describe.childRelationships) {
      const validRels = describe.childRelationships.filter(cr => cr.relationshipName);
      const items = fuzzyFilterAndSort(validRels, word, cr => cr.relationshipName)
        .slice(0, 30)
        .map(cr => ({
          label: cr.relationshipName,
          insert: cr.relationshipName,
          detail: `Child: ${cr.childSObject}`,
        }));
      return { context, prefix: word, items };
    }
    return { context, prefix: word, items: [] };
  }

  if (context === 'sosl_field') {
    const parenIdx = findUnclosedParen(before);
    if (parenIdx !== -1) {
      const objectName = lastWord(before.slice(0, parenIdx).trim());
      const describe = objectName && describeLookup(objectName);
      if (describe) {
        const items = fuzzyFilterAndSort(describe.fields, word, f => f.name)
          .slice(0, 30)
          .map(f => ({ label: f.name, insert: f.name, detail: f.type, info: f.label }));
        return { context, prefix: word, items };
      }
    }
    return { context, prefix: word, items: [] };
  }

  if (context === 'field') {
    const objectName = resolveCurrentObject(fullText);
    const describe = objectName && describeLookup(objectName);

    const fieldItems = describe
      ? describe.fields.map(f => ({ label: f.name, insert: f.name, detail: f.type, info: f.label }))
      : [];

    let childItems = [];
    if (describe && describe.childRelationships) {
      childItems = describe.childRelationships
        .filter(cr => cr.relationshipName)
        .map(cr => ({
          label: `(SELECT ... FROM ${cr.relationshipName})`,
          insert: `(SELECT Id FROM ${cr.relationshipName})`,
          detail: `Child: ${cr.childSObject}`,
        }));
    }

    const funcItems = AGGREGATE_FUNCS.map(f => ({ label: f, insert: f, detail: 'function' }));
    const kwItems = KEYWORDS.map(k => ({ label: k, insert: k, detail: 'keyword' }));

    const combined = [...fieldItems, ...childItems, ...funcItems, ...kwItems];
    const items = fuzzyFilterAndSort(combined, word, s => s.label).slice(0, 30);

    return { context, prefix: word, items };
  }

  // keyword context
  const items = fuzzyFilterAndSort(KEYWORDS, word, k => k)
    .slice(0, 20)
    .map(k => ({
      label: k,
      insert: k,
      detail: 'keyword',
    }));
  return { context: 'keyword', prefix: word, items };
}

export function resolveCurrentObjectAndAlias(fullText) {
  const cleanText = stripStrings(fullText);
  let stripped = '';
  let depth = 0;
  for (let i = 0; i < cleanText.length; i++) {
    if (cleanText[i] === '(') depth++;
    else if (cleanText[i] === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) stripped += cleanText[i];
  }
  const m = stripped.match(
    /\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*))?/i
  );
  if (!m) return null;
  const name = m[1];
  let alias = m[2];

  if (alias) {
    const upperAlias = alias.toUpperCase();
    const keywords = [
      'WHERE',
      'ORDER',
      'GROUP',
      'LIMIT',
      'OFFSET',
      'FOR',
      'UPDATE',
      'ALL',
      'ROWS',
      'WITH',
      'USING',
    ];
    if (keywords.includes(upperAlias)) {
      alias = null;
    }
  }
  return { name, alias };
}

/** Finds the outermost object name following the top-level FROM. */
export function resolveCurrentObject(fullText) {
  const info = resolveCurrentObjectAndAlias(fullText);
  return info ? info.name : null;
}

/** Walks a relationship hop path like "Account.Owner" off a base describe to find the related object name. */
function resolveRelationship(baseDescribe, relPath, describeLookup) {
  const hops = relPath.split('.');
  let currentDescribe = baseDescribe;

  for (let i = 0; i < hops.length; i++) {
    if (!currentDescribe) return null;
    const hop = hops[i];
    if (!hop) continue;

    const field = currentDescribe.fields.find(
      f => (f.relationshipName || '').toLowerCase() === hop.toLowerCase()
    );
    if (!field || !field.referenceTo || field.referenceTo.length === 0) return null;

    const targetObj = field.referenceTo[0];
    if (i === hops.length - 1) {
      return targetObj;
    }

    currentDescribe = describeLookup(targetObj);
  }
  return null;
}

export function quickSelectAllSoql(objectName, fieldNames) {
  return `SELECT ${fieldNames.join(', ')}\nFROM ${objectName}\nLIMIT 200`;
}
