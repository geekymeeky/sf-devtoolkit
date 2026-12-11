// Settings: a sticky index of the sections, plus a filter over their text.
import React, { useEffect, useState } from 'react';

const slug = t =>
  'set-' +
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Sticky list of the settings sections plus a filter over their text. Works on the rendered
 * sections (each `.settings-section` with an `h3`), so new sections show up on their own.
 */
export function SettingsIndex() {
  const [sections, setSections] = useState([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    const collect = () => {
      const els = [...document.querySelectorAll('.settings-body .settings-section')];
      setSections(
        els
          .map(el => {
            const h = el.querySelector('h3');
            if (!h) return null;
            el.id ||= slug(h.textContent);
            return { id: el.id, title: h.textContent };
          })
          .filter(Boolean)
      );
    };
    collect();
    // Some sections render after their data loads.
    const t = setTimeout(collect, 400);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const term = q.trim().toLowerCase();
    for (const el of document.querySelectorAll('.settings-body .settings-section')) {
      const title = (el.querySelector('h3')?.textContent || '').toLowerCase();
      const rows = [...el.querySelectorAll('.settings-row')];
      if (!term || title.includes(term)) {
        el.classList.remove('settings-hidden');
        rows.forEach(r => r.classList.remove('settings-hidden'));
        continue;
      }
      let any = false;
      for (const r of rows) {
        const hit = r.textContent.toLowerCase().includes(term);
        r.classList.toggle('settings-hidden', !hit);
        any ||= hit;
      }
      if (!rows.length) any = el.textContent.toLowerCase().includes(term);
      el.classList.toggle('settings-hidden', !any);
    }
  }, [q]);

  return (
    <nav className="settings-index" aria-label="Settings sections">
      <input
        className="input"
        type="search"
        placeholder="Find a setting…"
        aria-label="Find a setting"
        value={q}
        onChange={e => setQ(e.target.value)}
      />
      {sections.map(s => (
        <a
          key={s.id}
          href={`#${s.id}`}
          onClick={e => {
            e.preventDefault();
            document.getElementById(s.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }}
        >
          {s.title}
        </a>
      ))}
    </nav>
  );
}
