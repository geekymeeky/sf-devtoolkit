// Record panel (Alt+Shift+F): every field of the current record, with copy and inline
// edit. Loaded on first use so it costs nothing on pages where it's never opened.

/**
 * @param {{shadow: ShadowRoot, host: HTMLElement, send: Function, currentRecord: Function,
 *   esc: Function, getHealth: () => any}} deps
 */
export function createRecordPanel({ shadow, host, send, currentRecord, esc, getHealth }) {
  const panel = shadow.querySelector('.panel');
  let panelOpen = false;
  let panelData = null; // { fields, objectLabel, org, record }
  let panelFilter = '';
  let panelOnlyFilled = false;

  const fmtValue = v => {
    if (v === null || v === undefined) return '<span class="null">null</span>';
    if (typeof v === 'object') return esc(JSON.stringify(v));
    return esc(String(v));
  };

  const renderPanel = () => {
    const record = currentRecord();
    if (!record) return closePanel();
    // Panel state for automated tests (the shadow root is closed): loading | error | <field count>.
    host.dataset.panel = !panelData
      ? 'loading'
      : panelData.error
        ? 'error'
        : String(panelData.fields.length);
    let html = `<div class="panel-head"><div><div class="panel-title">${esc(panelData?.objectLabel || record.sObjectType)}</div><div class="panel-sub">${esc(record.id)}</div></div><button class="icon" data-act="close" aria-label="Close">×</button></div>`;
    // Production band; styled inline so the always-loaded content CSS doesn't grow.
    if (panelData?.org?.env === 'production') {
      html += `<div role="status" style="margin:0 0 8px;padding:4px 10px;border-top:3px solid #e5484d;background:rgba(229,72,77,.14);color:#ff8b8f;font:600 11px/1.5 system-ui,sans-serif;letter-spacing:.06em">PRODUCTION <span style="color:#eee;letter-spacing:0;font-weight:500">${esc(panelData.org.name || '')}</span></div>`;
    }
    if (!panelData) {
      html += '<div class="note">Loading fields…</div>';
    } else if (panelData.error) {
      html += `<div class="note error">${esc(panelData.error)}</div>`;
    } else {
      const q = panelFilter.trim().toLowerCase();
      const shown = panelData.fields.filter(
        f =>
          (!panelOnlyFilled || (f.value !== null && f.value !== '')) &&
          (!q ||
            f.label.toLowerCase().includes(q) ||
            f.name.toLowerCase().includes(q) ||
            String(f.value ?? '')
              .toLowerCase()
              .includes(q))
      );
      html += `<div class="panel-tools"><input class="filter" placeholder="Filter fields or values…" value="${esc(panelFilter)}" aria-label="Filter fields"><label class="chk"><input type="checkbox" data-act="filled" ${panelOnlyFilled ? 'checked' : ''}> With values</label></div>`;
      html += `<div class="panel-actions"><button data-act="copyJson">Copy JSON</button><button data-act="copySoql">Copy SOQL</button><button data-act="copyApex">Copy Apex</button><button data-act="access" title="Open Security in DevToolkit with this record">Who can see this?</button></div>`;
      html += `<div class="panel-hint">Click a name or value to copy${panelData.org?.readOnly ? '' : ' · double-click an editable value to edit'}</div>`;
      html += '<div class="fields">';
      for (const f of shown) {
        html += `<div class="field" data-name="${esc(f.name)}"><div class="f-label" title="${esc(f.type)}">${esc(f.label)}<button class="f-api" data-copy="${esc(f.name)}">${esc(f.name)}</button></div><div class="f-value ${f.editable && !panelData.org?.readOnly ? 'editable' : ''}" data-copy-value="1">${fmtValue(f.value)}</div></div>`;
      }
      if (!shown.length) html += '<div class="note">No fields match.</div>';
      html += '</div>';
    }
    panel.innerHTML = html;
    const filter = panel.querySelector('input.filter');
    if (filter && panel.dataset.focusFilter) {
      filter.focus();
      filter.setSelectionRange(filter.value.length, filter.value.length);
    }
  };

  const openRecordPanel = () => {
    const record = currentRecord();
    if (!record) return;
    panelOpen = true;
    panelData = null;
    panel.classList.remove('hidden');
    renderPanel();
    send({ action: 'getRecordData', sObjectType: record.sObjectType, id: record.id }, res => {
      if (!panelOpen) return;
      panelData = res?.success ? res : { error: res?.error || 'Could not load the record.' };
      panel.dataset.focusFilter = '1';
      renderPanel();
    });
  };
  const closePanel = () => {
    panelOpen = false;
    panel.classList.add('hidden');
    delete host.dataset.panel;
  };

  const flash = (el, text = 'Copied') => {
    const old = el.getAttribute('data-flash');
    if (old) return;
    el.setAttribute('data-flash', text);
    setTimeout(() => el.removeAttribute('data-flash'), 900);
  };

  panel.addEventListener('input', e => {
    if (e.target.matches('input.filter')) {
      panelFilter = e.target.value;
      panel.dataset.focusFilter = '1';
      renderPanel();
    }
  });
  panel.addEventListener('change', e => {
    if (e.target.matches('[data-act="filled"]')) {
      panelOnlyFilled = e.target.checked;
      delete panel.dataset.focusFilter;
      renderPanel();
    }
  });
  panel.addEventListener('click', e => {
    const record = currentRecord();
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') return closePanel();
    if (act === 'access' && record) {
      send({ action: 'openDevToolkit', route: `/security/record:${record.id}` });
      return;
    }
    if (!panelData?.fields || !record) return;
    const filled = panelData.fields.filter(
      f => f.value !== null && f.type !== 'address' && f.type !== 'location'
    );
    if (act === 'copyJson') {
      const obj = Object.fromEntries(panelData.fields.map(f => [f.name, f.value]));
      navigator.clipboard.writeText(JSON.stringify(obj, null, 2)).then(() => flash(e.target));
    } else if (act === 'copySoql') {
      const names = panelData.fields
        .filter(f => f.type !== 'address' && f.type !== 'location')
        .map(f => f.name);
      navigator.clipboard
        .writeText(
          `SELECT ${names.join(', ')}\nFROM ${record.sObjectType}\nWHERE Id = '${record.id}'`
        )
        .then(() => flash(e.target));
    } else if (act === 'copyApex') {
      const lit = v =>
        typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
      const assignable = filled.filter(f => f.editable);
      const apex = `${record.sObjectType} rec = new ${record.sObjectType}(\n  Id = '${record.id}'${assignable.map(f => `,\n  ${f.name} = ${lit(f.value)}`).join('')}\n);`;
      navigator.clipboard.writeText(apex).then(() => flash(e.target));
    }
    const api = e.target.closest('[data-copy]');
    if (api) navigator.clipboard.writeText(api.dataset.copy).then(() => flash(api));
    const val = e.target.closest('[data-copy-value]');
    if (val && !val.querySelector('input')) {
      const f = panelData.fields.find(x => x.name === val.parentElement.dataset.name);
      navigator.clipboard
        .writeText(
          f.value === null
            ? ''
            : typeof f.value === 'object'
              ? JSON.stringify(f.value)
              : String(f.value)
        )
        .then(() => flash(val));
    }
  });
  panel.addEventListener('dblclick', e => {
    const valEl = e.target.closest('.f-value.editable');
    if (!valEl || valEl.querySelector('input')) return;
    const record = currentRecord();
    const f = panelData.fields.find(x => x.name === valEl.parentElement.dataset.name);
    const input = document.createElement('input');
    input.className = 'edit';
    input.value = f.value === null ? '' : String(f.value);
    valEl.textContent = '';
    valEl.appendChild(input);
    input.focus();
    input.select();
    const cancel = () => renderPanel();
    input.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') cancel();
      if (ev.key !== 'Enter') return;
      const newVal = input.value;
      if (String(f.value ?? '') === newVal) return cancel();
      const isProd = panelData.org?.env === 'production' || getHealth()?.org?.env === 'production';
      if (isProd) {
        const name = panelData.org?.name || getHealth()?.org?.name || 'production';
        const typed = window.prompt(`Production org. Type "${name}" to save ${f.name}:`);
        if ((typed || '').trim().toLowerCase() !== name.trim().toLowerCase()) return cancel();
      }
      input.disabled = true;
      send(
        {
          action: 'updateRecordField',
          sObjectType: record.sObjectType,
          id: record.id,
          field: f.name,
          value: newVal,
          before: f.value,
        },
        res => {
          if (res?.success) {
            f.value = res.value;
            renderPanel();
            const el = panel.querySelector(`.field[data-name="${CSS.escape(f.name)}"] .f-value`);
            if (el) flash(el, 'Saved — reload the page to see it');
          } else {
            input.disabled = false;
            input.title = res?.error || 'Save failed';
            input.classList.add('bad');
          }
        }
      );
    });
    input.addEventListener('blur', () => !input.disabled && cancel());
  });

  return {
    open: openRecordPanel,
    close: closePanel,
    isOpen: () => panelOpen,
    isEditing: () => !!panel.querySelector('input.edit'),
  };
}
