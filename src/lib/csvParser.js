// src/lib/csvParser.js

/**
 * Parses a CSV string into a 2D array of strings.
 * Fully RFC-4180 compliant (handles quotes, commas in quotes, newlines in quotes, escaped quotes).
 *
 * @param {string} text - The CSV text to parse.
 * @returns {string[][]} A 2D array representing rows and columns.
 */
export function parseCSV(text) {
  const result = [];
  let currentLine = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentVal += '"';
        i++; // Skip the escaped quote
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentVal += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentLine.push(currentVal);
        currentVal = '';
      } else if (char === '\n') {
        if (currentVal.endsWith('\r')) {
          currentVal = currentVal.slice(0, -1);
        }
        currentLine.push(currentVal);
        result.push(currentLine);
        currentLine = [];
        currentVal = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentLine.push(currentVal);
        result.push(currentLine);
        currentLine = [];
        currentVal = '';
        i++; // skip \n
      } else {
        currentVal += char;
      }
    }
  }

  // Handle the last line if it doesn't end with a newline
  if (currentVal !== '' || currentLine.length > 0) {
    if (currentVal.endsWith('\r')) {
      currentVal = currentVal.slice(0, -1);
    }
    currentLine.push(currentVal);
    // Ignore a completely empty last line (common in trailing newline files)
    if (!(currentLine.length === 1 && currentLine[0] === '')) {
      result.push(currentLine);
    }
  }

  return result;
}

/**
 * Generates a CSV string from a 2D array of strings.
 *
 * @param {string[][]} rows - The 2D array to stringify.
 * @returns {string} The CSV text.
 */
export function generateCSV(rows) {
  return rows
    .map(row =>
      row
        .map(cell => {
          let str = String(cell ?? '');
          if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
            return '"' + str.replace(/"/g, '""') + '"';
          }
          return str;
        })
        .join(',')
    )
    .join('\r\n');
}
