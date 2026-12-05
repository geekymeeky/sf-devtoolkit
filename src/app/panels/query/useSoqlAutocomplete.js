// Editor autocomplete for one query tab: suggestions from the describe cache, fetching
// missing describes in the background, and the popup position under the caret.
import { useCallback, useRef, useState } from 'react';
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import * as ac from '../../../lib/soqlAutocomplete.js';
import { getCaretCoords } from './editor.jsx';
import { replaceText } from '../../editor/dom.js';
import { CACHE_TTL_MS, localCache } from './shared.js';

export function useSoqlAutocomplete({ org, textareaRef }) {
  const [suggestions, setSuggestions] = useState([]);
  const [suggestVisible, setSuggestVisible] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestPos, setSuggestPos] = useState({ top: 0, left: 0 });

  // Describe helpers
  const ensureSObjectDescribe = async name => {
    if (!name || localCache.sobjects[name]) return localCache.sobjects[name] || null;
    try {
      const cached = await storage.getSObjectDescribeCache(org.id, name);
      if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        localCache.sobjects[name] = cached.data;
        return cached.data;
      }
      const data = await sfClient.describeSObject(org, name);
      await storage.setSObjectDescribeCache(org.id, name, data);
      localCache.sobjects[name] = data;
      return data;
    } catch {
      return null;
    }
  };

  const describeLookup = name => {
    if (name === '__global__') return localCache.global || [];
    return localCache.sobjects[name] || null;
  };

  // Refs for async callbacks
  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;
  const suggestIndexRef = useRef(suggestIndex);
  suggestIndexRef.current = suggestIndex;

  // Autocomplete logic
  const updateSuggestions = useCallback(
    (currentText, force = false) => {
      if (!textareaRef.current) return;
      const cursor = textareaRef.current.selectionStart;
      const textToUse = typeof currentText === 'string' ? currentText : textareaRef.current.value;

      const missingObjects = new Set();
      const trackingDescribeLookup = name => {
        const res = describeLookup(name);
        if (!res && name && name !== '__global__') missingObjects.add(name);
        return res;
      };

      const prevActiveItem =
        suggestIndexRef.current >= 0 ? suggestionsRef.current[suggestIndexRef.current] : null;
      const result = ac.getSuggestions(textToUse, cursor, trackingDescribeLookup);
      setSuggestions(result.items);

      let nextIndex = -1;
      if (prevActiveItem) {
        nextIndex = result.items.findIndex(
          item => item.label === prevActiveItem.label && item.insert === prevActiveItem.insert
        );
      }
      setSuggestIndex(nextIndex);

      const showSuggest = result.items.length > 0 && (force || result.prefix.length > 0);
      setSuggestVisible(showSuggest);

      if (showSuggest) {
        const coords = getCaretCoords(textareaRef.current, cursor);
        setSuggestPos({
          top: coords.top + 20,
          left: Math.min(coords.left, textareaRef.current.clientWidth - 240),
        });
      }

      const objectName = ac.resolveCurrentObject(textToUse);
      if (objectName && !describeLookup(objectName)) {
        missingObjects.add(objectName);
      }

      if (missingObjects.size > 0) {
        let promises = [];
        for (const obj of missingObjects) promises.push(ensureSObjectDescribe(obj));
        Promise.all(promises).then(() => {
          if (
            document.activeElement === textareaRef.current &&
            textareaRef.current.selectionStart === cursor
          ) {
            updateSuggestions(textareaRef.current.value, force);
          }
        });
      }
    },
    [org?.id]
  );

  const applySuggestion = item => {
    if (!textareaRef.current) return;
    const textarea = textareaRef.current;
    const cursor = textarea.selectionStart;
    const currentSoql = textarea.value;
    const before = currentSoql.slice(0, cursor);
    const wordMatch = before.match(/[A-Za-z0-9_.]+$/);
    const start = wordMatch ? cursor - wordMatch[0].length : cursor;

    // Goes through the browser's undo stack, so Cmd/Ctrl+Z undoes an accepted suggestion.
    replaceText(textarea, start, cursor, item.insert);
    setSuggestVisible(false);
  };

  return {
    suggestions,
    suggestVisible,
    setSuggestVisible,
    suggestIndex,
    setSuggestIndex,
    suggestPos,
    updateSuggestions,
    applySuggestion,
    ensureSObjectDescribe,
  };
}
