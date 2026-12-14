import { isDeepStrictEqual } from 'node:util';
/** Serialize identically for budget checks and disk output. */
export const serialize = obj => JSON.stringify(obj, null, 2) + '\n';
/** Trim only the public map. The asserter has a separate complete observation. */
export function makeMap(observation, ui, net, err) {
  const map = {schemaVersion:2,meta:{truncated:false,complete:observation.complete,reasons:observation.reasons},ui,net:structuredClone(net),err:[...err]};
  const lists = [ui.interactive,ui.data.tables,ui.data.lists,ui.feedback,ui.modals,map.net,map.err];
  while (Buffer.byteLength(serialize(map)) > 16384) {
    const list = lists.filter(l => l.length).sort((a,b) => Buffer.byteLength(serialize(b))-Buffer.byteLength(serialize(a)))[0];
    list.splice(Math.floor(list.length / 2));
    map.meta.truncated = true;
  }
  return map;
}
/** Compare versioned maps without starting a browser. */
export function diff(a,b) {
  for (const m of [a,b]) {
    if (m?.schemaVersion !== 2) throw new Error('UNSUPPORTED_MAP_VERSION');
    if (!m.meta || !m.ui?.data || !Array.isArray(m.net) || !Array.isArray(m.err)) throw new Error('INVALID_MAP');
  }
  const complete = [a,b].every(m => m.meta.complete && !m.meta.truncated);
  // A repeated request in a later step is the same endpoint contract.
  const contracts = rows => [...new Set(rows.map(({step,...row})=>JSON.stringify(row)))].sort();
  const structure = m => [m.ui.interactive,m.ui.data.tables.map(t=>t.cols),m.ui.data.lists.length,m.ui.modals,m.ui.feedback,contracts(m.net),contracts(m.err)];
  const drift = !complete ? 'partial' : !isDeepStrictEqual(structure(a),structure(b)) ? 'structure' : isDeepStrictEqual(a.ui.data,b.ui.data) ? 'none' : 'data';
  return {schemaVersion:2,complete,drift};
}
