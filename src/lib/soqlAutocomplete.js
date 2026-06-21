// src/lib/soqlAutocomplete.js
// A pragmatic, heuristic SOQL autocomplete — not a full parser. It looks backward
// from the cursor for the nearest clause keyword to decide what to suggest next.
// Good enough to be genuinely useful while staying entirely client-side and dependency-free.

const KEYWORDS = [
  "SELECT", "FROM", "WHERE", "AND", "OR", "NOT", "ORDER BY", "GROUP BY",
  "LIMIT", "OFFSET", "IN", "NOT IN", "LIKE", "INCLUDES", "EXCLUDES",
  "NULL", "TRUE", "FALSE", "ASC", "DESC", "NULLS FIRST", "NULLS LAST",
  "WITH SECURITY_ENFORCED", "FOR VIEW", "FOR REFERENCE", "TODAY",
  "YESTERDAY", "THIS_WEEK", "LAST_WEEK", "THIS_MONTH", "LAST_MONTH",
  "THIS_YEAR", "LAST_YEAR", "LAST_N_DAYS:", "NEXT_N_DAYS:",
];

const AGGREGATE_FUNCS = ["COUNT()", "COUNT(", "SUM(", "AVG(", "MIN(", "MAX(", "DISTINCT"];

function lastWord(text) {
  const m = text.match(/[A-Za-z0-9_.]+$/);
  return m ? m[0] : "";
}

function lastMatchIndex(text, regex) {
  let lastIdx = -1;
  let m;
  const re = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : regex.flags + "g");
  while ((m = re.exec(text)) !== null) {
    lastIdx = m.index;
    if (m.index === re.lastIndex) re.lastIndex++; // guard against zero-width matches
  }
  return lastIdx;
}

// Strip out string literals so keywords inside them are ignored. 
// Replaces strings with whitespace to preserve character indices if needed.
function stripStrings(text) {
  return text.replace(/'[^'\\]*(?:\\.[^'\\]*)*'/g, (m) => " ".repeat(m.length));
}

/**
 * Determine the editing context just before the cursor.
 * Returns one of: 'object' | 'field' | 'keyword' | 'value'
 */
export function detectContext(textBeforeCursor) {
  const cleanText = stripStrings(textBeforeCursor);
  // Check if we are inside a subquery
  let openParenCount = 0;
  let lastOpenParenIdx = -1;
  for (let i = cleanText.length - 1; i >= 0; i--) {
      if (cleanText[i] === ')') openParenCount++;
      else if (cleanText[i] === '(') {
          if (openParenCount === 0) {
              lastOpenParenIdx = i;
              break;
          }
          openParenCount--;
      }
  }

  if (lastOpenParenIdx !== -1) {
      const insideText = textBeforeCursor.slice(lastOpenParenIdx + 1);
      if (/\bSELECT\b/i.test(insideText)) {
          // We are inside a subquery!
          const upper = insideText.toUpperCase();
          const lastFrom = lastMatchIndex(upper, /\bFROM\b/g);
          const lastSelect = lastMatchIndex(upper, /\bSELECT\b/g);
          const lastWhere = Math.max(
              lastMatchIndex(upper, /\bWHERE\b/g),
              lastMatchIndex(upper, /\bAND\b/g),
              lastMatchIndex(upper, /\bOR\b/g)
          );
          if (lastFrom > lastSelect && lastFrom === Math.max(lastFrom, lastWhere)) {
              return "child_object";
          }
          if (lastSelect !== -1 && (lastFrom === -1 || lastSelect > lastFrom)) {
              return "field";
          }
          return "keyword";
      }
  }

  const upper = cleanText.toUpperCase();
  const lastFrom = lastMatchIndex(upper, /\bFROM\b/g);
  const lastSelect = lastMatchIndex(upper, /\bSELECT\b/g);
  const lastWhere = Math.max(
    lastMatchIndex(upper, /\bWHERE\b/g),
    lastMatchIndex(upper, /\bAND\b/g),
    lastMatchIndex(upper, /\bOR\b/g)
  );
  const lastOrderGroup = Math.max(lastMatchIndex(upper, /\bORDER\s+BY\b/g), lastMatchIndex(upper, /\bGROUP\s+BY\b/g));

  // Typing the object name right after FROM
  if (lastFrom > lastSelect && lastFrom === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return "object";
  }
  // Inside SELECT ... FROM
  if (lastSelect !== -1 && (lastFrom === -1 || lastSelect > lastFrom)) {
    return "field";
  }
  // After WHERE/AND/OR or ORDER BY/GROUP BY
  if (lastWhere !== -1 && lastWhere === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return "field";
  }
  if (lastOrderGroup !== -1 && lastOrderGroup === Math.max(lastFrom, lastWhere, lastOrderGroup)) {
    return "field";
  }
  return "keyword";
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
  const dotIdx = word.lastIndexOf(".");
  if (dotIdx > -1 && context === "field") {
    const relPath = word.slice(0, dotIdx);
    const typed = word.slice(dotIdx + 1);
    const objectName = resolveCurrentObject(fullText);
    const describe = objectName && describeLookup(objectName);
    const relatedObject = describe && resolveRelationship(describe, relPath, describeLookup);
    const relatedDescribe = relatedObject && describeLookup(relatedObject);
    if (relatedDescribe) {
      const items = relatedDescribe.fields
        .filter((f) => f.name.toLowerCase().startsWith(typed.toLowerCase()))
        .slice(0, 25)
        .map((f) => ({
          label: f.name,
          insert: relPath + "." + f.name,
          detail: f.type,
        }));
      return { context: "field", prefix: word, items };
    }
    return { context: "field", prefix: word, items: [] };
  }

  if (context === "object") {
    const objects = describeLookup("__global__") || [];
    const items = objects
      .filter((o) => o.name.toLowerCase().startsWith(word.toLowerCase()))
      .slice(0, 30)
      .map((o) => ({ label: o.name, insert: o.name, detail: o.label }));
    return { context, prefix: word, items };
  }

  if (context === "child_object") {
    const objectName = resolveCurrentObject(fullText);
    const describe = objectName && describeLookup(objectName);
    if (describe && describe.childRelationships) {
        const items = describe.childRelationships
            .filter(cr => cr.relationshipName && cr.relationshipName.toLowerCase().startsWith(word.toLowerCase()))
            .slice(0, 30)
            .map(cr => ({
                label: cr.relationshipName,
                insert: cr.relationshipName,
                detail: `Child: ${cr.childSObject}`
            }));
        return { context, prefix: word, items };
    }
    return { context, prefix: word, items: [] };
  }

  if (context === "field") {
    const objectName = resolveCurrentObject(fullText);
    const describe = objectName && describeLookup(objectName);
    const fieldItems = describe
      ? describe.fields
          .filter((f) => f.name.toLowerCase().startsWith(word.toLowerCase()))
          .slice(0, 30)
          .map((f) => ({ label: f.name, insert: f.name, detail: f.type }))
      : [];
      
    // Suggest child relationships as full subqueries
    let childItems = [];
    if (describe && describe.childRelationships) {
        childItems = describe.childRelationships
            .filter(cr => cr.relationshipName && cr.relationshipName.toLowerCase().startsWith(word.toLowerCase()))
            .slice(0, 15)
            .map(cr => ({
                label: `(SELECT ... FROM ${cr.relationshipName})`,
                insert: `(SELECT Id FROM ${cr.relationshipName})`,
                detail: `Child: ${cr.childSObject}`
            }));
    }

    const funcItems = AGGREGATE_FUNCS.filter((f) => f.toLowerCase().startsWith(word.toLowerCase())).map(
      (f) => ({ label: f, insert: f, detail: "function" })
    );
    return { context, prefix: word, items: [...fieldItems, ...childItems, ...funcItems] };
  }

  // keyword context
  const items = KEYWORDS.filter((k) => k.toLowerCase().startsWith(word.toLowerCase())).map((k) => ({
    label: k,
    insert: k,
    detail: "keyword",
  }));
  return { context: "keyword", prefix: word, items };
}

/** Finds the outermost object name following the top-level FROM. */
export function resolveCurrentObject(fullText) {
  const cleanText = stripStrings(fullText);
  let stripped = "";
  let depth = 0;
  for (let i = 0; i < cleanText.length; i++) {
      if (cleanText[i] === '(') depth++;
      else if (cleanText[i] === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0) stripped += cleanText[i];
  }
  const m = stripped.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  return m ? m[1] : null;
}

/** Walks a relationship hop path like "Account.Owner" off a base describe to find the related object name. */
function resolveRelationship(baseDescribe, relPath, describeLookup) {
  const hops = relPath.split(".");
  let currentDescribe = baseDescribe;
  
  for (let i = 0; i < hops.length; i++) {
      if (!currentDescribe) return null;
      const hop = hops[i];
      if (!hop) continue;
      
      const field = currentDescribe.fields.find(
          (f) => (f.relationshipName || "").toLowerCase() === hop.toLowerCase()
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
  return `SELECT ${fieldNames.join(", ")}\nFROM ${objectName}\nLIMIT 200`;
}
