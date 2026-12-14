/**
 * Capture one DOM subtree in its own frame.
 * @param {HTMLElement} root
 * @returns {{evidence:string[],complete:boolean,reasons:string[],ui:object}}
 */
export function observe(root) {
  const doc = root.ownerDocument;
  const evidence = [];
  const ui = { interactive: [], data: { tables: [], lists: [] }, feedback: [], modals: [] };
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const text = el => (el?.innerText ?? '').trim();
  const elements = [root, ...root.querySelectorAll('*')].filter(visible);
  const reasons = new Set();
  for (const el of elements) {
    if (el.matches('iframe,frame')) reasons.add('frame-unexplored');
    if (el.shadowRoot) reasons.add('shadow-unexplored');
    const rows = el.matches('table,[role=grid],[role=table],[aria-rowcount]') ?
      el.querySelectorAll('tr,[role=row]') : [];
    if (+el.getAttribute('aria-rowcount') > rows.length || el.getAttribute('aria-rowcount') === '-1') reasons.add('virtualized');
    if (el.matches('script,style,noscript')) continue;
    // innerText preserves visible phrases spanning inline markup within this scope.
    if (el === root) evidence.push(text(el));
    // A text run cannot borrow its neighbour's label or metadata.
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.textContent.trim()) evidence.push(node.textContent);
    }
    const role = el.getAttribute('role') || ({a:'link',textarea:'textbox',select:'combobox',input:({checkbox:'checkbox',radio:'radio',button:'button',submit:'button'})[el.type] || 'textbox'})[el.localName] || el.localName;
    if (el.matches('button,input,select,textarea,a[href],[role],summary')) {
      const labels = (el.getAttribute('aria-labelledby') || '').split(/\s+/)
        .map(id => doc.getElementById(id)).filter(node => node && root.contains(node));
      const name = labels.map(text).join(' ') || el.getAttribute('aria-label') ||
        Array.from(el.labels || []).filter(node => root.contains(node)).map(text).join(' ') ||
        el.getAttribute('alt') || text(el);
      if (name) evidence.push(name);
      if (el.matches('input,textarea,select') && el.type !== 'password') evidence.push(el.value);
      const candidate = el.id ? '#' + CSS.escape(el.id) : ['data-testid','aria-label','name'].reduce((best,attr) => {
        const value = el.getAttribute(attr);
        return best || (value && /^[a-zA-Z][a-zA-Z0-9 _-]{0,63}$/.test(value) ?
          el.localName + '[' + attr + '=' + JSON.stringify(value) + ']' : null);
      },null);
      const loc = candidate && doc.querySelectorAll(candidate).length === 1 ? candidate : null;
      if (!['alert','status','dialog','row','cell'].includes(role))
        ui.interactive.push({role, name, loc, disabled: !!el.disabled});
    }
    if (el.matches('table,[role=table],[role=grid]')) ui.data.tables.push({
      cols: Array.from(el.querySelectorAll('th,[role=columnheader]'), text),
      rows: rows.length, sample: text(el.querySelector('tbody tr,[role=row] [role=cell]'))
    });
    if (el.matches('ul,ol,[role=list]')) ui.data.lists.push({count: el.children.length, sample: text(el.firstElementChild)});
    if (el.matches('[role=alert],[role=status],[aria-live]')) ui.feedback.push(text(el));
    if (el.matches('dialog,[role=dialog]')) ui.modals.push(text(el));
  }
  return { evidence, complete: !reasons.size, reasons: [...reasons], ui };
}
