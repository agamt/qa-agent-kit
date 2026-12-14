/** Redact human-facing labels. Never send raw network/error objects here. */
function label(value) {
  let decoded = String(value);
  for (let i = 0; i < 3; i++) {
    const next = decoded.replace(/(?:%[0-9a-f]{2})+/gi, part => {
      try { return decodeURIComponent(part); } catch { return '[encoded]'; }
    });
    if (next === decoded) break;
    decoded = next;
  }
  return decoded.replace(/https?:\/\/[^\s]+/gi, '[url]')
    .replace(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\b(?:bearer\s+\S+|(?:password|secret|token|authorization|api[_-]?key)\s*[:=]\s*\S+)/gi, '[secret]')
    .replace(/\b[\w-]{32,}\b/g, '[identifier]').slice(0, 240);
}

/** Project observation to the public schema. Evidence and control values stay in memory. */
export function publicUI({ui}) {
  const controlNames = new Map();
  for (const {role,name} of ui.interactive) {
    const key = JSON.stringify([role,name]);
    controlNames.set(key,(controlNames.get(key) || 0)+1);
  }
  return {
    interactive: ui.interactive.map(({role,name,loc,disabled}) => {
      const usable = loc && /^(?:#[A-Za-z_][\w-]{0,62}|[a-z][a-z0-9-]*\[(?:data-testid|name|aria-label)="[a-zA-Z][\w -]{0,63}"\])$/.test(loc) && label(loc) === loc;
      const safeName = label(name);
      const named = !loc && safeName === name && /^[a-z][a-z0-9-]*$/.test(role) &&
        /^[\p{L}\p{N} _-]{1,80}$/u.test(name) && controlNames.get(JSON.stringify([role,name])) === 1;
      const replay = usable ? loc : named ? "getByRole('" + role + "', { name: '" + name + "' })" : null;
      return {role:label(role),name:safeName,loc:replay,locStatus:replay ? 'usable' : loc || safeName !== name ? 'unusable-pii' : 'unavailable',disabled};
    }),
    data: {tables:ui.data.tables.map(t => ({cols:t.cols.map(label),rows:t.rows,sample:label(t.sample)})),
      lists:ui.data.lists.map(l => ({count:l.count,sample:label(l.sample)}))},
    feedback:ui.feedback.map(label),modals:ui.modals.map(label)
  };
}

/** No URL credentials, query values, header values or raw bodies leave this projection. */
export function endpoint(url) {
  return new URL(url).pathname.split('/').map(part =>
    /^[a-z][a-z_-]{0,30}$/i.test(part) ? part : part ? ':id' : '').join('/');
}

const publicFields = new Set(['id','name','type','status','code','message','data','items','results','total','count','page','limit','offset','errors','success','createdAt','updatedAt']);
/** Expose only contract fields already approved for artifacts. */
export const keyNames = keys => [...new Set([...keys].map(k=>publicFields.has(k) ? k : ':other'))].sort();
/** Arbitrary dictionary keys may be secrets; collapse unrecognized names. */
export function schema(value, depth = 0) {
  if (Array.isArray(value)) return ['array', value.length && depth < 3 ? schema(value[0], depth+1) : null];
  if (!value || typeof value !== 'object') return value === null ? 'null' : typeof value;
  if (depth === 3) return 'object';
  const fields = Object.entries(value);
  const result = Object.fromEntries(fields.filter(([key]) => publicFields.has(key))
    .map(([key,item]) => [key,schema(item,depth+1)]));
  if (fields.some(([key]) => !publicFields.has(key))) result.otherFields = true;
  return result;
}
