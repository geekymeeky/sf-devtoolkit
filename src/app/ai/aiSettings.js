// AI assistant settings (tiny module so panels can check it without loading the assistant).
import { useEffect, useState } from 'react';
import * as storage from '../../lib/storage.js';

export const DEFAULT_AI_SETTINGS = {
  enabled: false,
  model: 'claude-opus-5-5',
  redact: 'production',
};

export async function getAiSettings() {
  const s = await storage.getSettings();
  return { ...DEFAULT_AI_SETTINGS, ...(s.ai || {}) };
}

/** Whether the assistant is turned on (for showing entry points). */
export function useAiEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    getAiSettings().then(s => setEnabled(!!s.enabled));
  }, []);
  return enabled;
}
