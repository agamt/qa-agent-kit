import { createHash } from 'node:crypto'
import catalog from './patterns/v1/catalog.json' with { type: 'json' }

export const unknown = 'NEEDS_CONFIRMATION'
const order = (a,b) => a < b ? -1 : a > b ? 1 : 0
function canonical(x) {
  if (Array.isArray(x)) return x.map(canonical)
  if (!x || typeof x !== 'object') return x
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])]))
}
const encode = x => JSON.stringify(canonical(x))
const sorted = xs => xs.sort((a,b) => order(encode(a), encode(b)))

function collect(model, issues) {
  const fields = new Map()
  for (const {field, source, rules} of model.facts) {
    const proof = model.sources[source]
    const scope = {...model.scope, op:proof?.op ?? model.scope.op}
    if (!proof?.ref || !proof.docType || !scope.op || !scope.actor || !scope.version ||
        !['approved-contract','implementation-derived','observed-runtime'].includes(proof.authority))
      throw Error('Incomplete provenance: ' + source)
    const key = encode([scope,field])
    if (!fields.has(key)) fields.set(key,{scope,field,claims:{}})
    const group = fields.get(key)
    for (const [attr,value] of Object.entries(rules))
      (group.claims[attr] ??= []).push({value,proof:{...proof,scope}})
  }
  for (const group of fields.values()) {
    group.rules = {}
    for (const [attr,claims] of Object.entries(group.claims)) {
      sorted(claims)
      const approved = claims.filter(c => c.proof.authority === 'approved-contract')
      const distinct = list => new Set(list.map(c => encode(c.value))).size
      if (distinct(claims)>1) issues.push({type:'SOURCE_CONFLICT',scope:group.scope,
        field:group.field,attr,claims,unresolved:distinct(approved)!==1})
      if (distinct(approved)===1) group.rules[attr] = approved[0].value
    }
  }
  return fields.values()
}

export function generate(model) {
  const candidates = [], issues = [], used = new Set()
  const gaps = Object.fromEntries(Object.keys(catalog).map(k => [k,[]]))
  const meta = model.meta ?? {}
  if (meta.truncated || meta.complete === false || meta.otherFields || meta.pageVerified === false)
    issues.push({type:'METADATA_INCOMPLETE'})
  if (meta.status !== undefined) issues.push({type:'HINT_POSSIBLE_STATE_FIELD'})

  for (const {field,scope,rules:r,claims} of collect(model, issues)) {
    function gap(code,reason) { gaps[code].push({field,reason}) }
    function emit(code,role,value,outcome,preconditions={},assertions={outcome},aliases=[]) {
      used.add(code)
      const pattern = code === 'BVA' ? code + r.mode : code
      const id = ['PAT-'+pattern,scope.op,field,role].join(':')
      const spec = {scope,value,preconditions,expectedOutcome:outcome,
        expectedStatus:unknown,requiredAssertions:assertions}
      const specFingerprint = createHash('sha256').update(encode(spec)).digest('hex')
      candidates.push({id,field,code,role,aliases,defaultLayer:catalog[code].layer,
        ...spec,specFingerprint,sources:sorted([...new Set(Object.values(claims).flat()
          .map(c => c.proof.ref))])})
    }
    if ('required' in claims) {
      if (typeof r.required !== 'boolean') gap('P',unknown)
      else for (const role of catalog.P.checks) {
        const required = role === 'missing' ? r.required :
          typeof r.nullable === 'boolean' ? !r.nullable : undefined
        emit('P',role,role,required === undefined ? unknown : required ? 'REJECT' : 'ACCEPT')
      }
    }
    if (['min','max','step','maxRef'].some(k => k in claims)) {
      const {min,step,mode,maxRef} = r
      const max = maxRef ? model.seed?.[maxRef] : r.max
      const missing = maxRef && max == null
      if (missing || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) ||
          step !== 1 || !catalog.BVA.roles[mode] || ('maxRef' in claims && 'max' in claims)) {
        for (const code of ['EP','BVA']) gap(code,missing?'MISSING_DYNAMIC_REF':'INCOMPLETE_RANGE')
      } else {
        const pre = maxRef ? {[maxRef]:max} : {stock:r.stock}
        const empty = min > max
        if (empty) issues.push({type:'NO_VALID_PARTITION',field})
        const values = {'min-1':min-1,min,'min+1':min+1,'max-1':max-1,max,'max+1':max+1}
        const byValue = new Map()
        for (const role of empty ? ['min','max'] : catalog.BVA.roles[mode]) {
          const value = values[role]
          if (!byValue.has(value)) byValue.set(value,[])
          byValue.get(value).push(role)
        }
        const outcome = v => v >= min && v <= max ? 'ACCEPT' : 'REJECT'
        for (const [value,roles] of byValue) {
          const role = roles.find(k => k==='max' || k==='min') ?? roles[0]
          emit('BVA',role,value,outcome(value),pre,undefined,roles)
        }
        const sample = {below:min-1,inside:min,above:max+1}
        for (const role of catalog.EP.checks) {
          if (role==='inside' && empty) continue
          emit('EP',role,sample[role],outcome(sample[role]),pre)
        }
      }
    }
    if (r.decision) {
      const {conditions,rows,promoAmbiguous} = r.decision
      if (conditions.length !== 2) throw Error('Pilot requires two binary conditions')
      for (const bits of ['00','01','10','11']) {
        emit('DT',bits,bits,rows[bits] ?? unknown,
          promoAmbiguous ? {conditions,promo:false} : {conditions})
        if (promoAmbiguous) emit('DT','promo:'+bits,bits,
          promoAmbiguous.includes(bits) ? unknown : rows[bits] ?? unknown,{conditions,promo:true})
      }
    }
    for (const t of r.transitions ?? []) {
      const path = t.from+'->'+t.to
      const post = t.postconditions ?? []
      if (/cancel|void|refund|reject|reverse/i.test(scope.op+' '+t.to) &&
          !post.length && !t.noSideEffectConfirmedBy)
        issues.push({type:'UNSPECIFIED_REVERSAL_EFFECT',path})
      const targets = Object.fromEntries(post.map(p => [p.id,p.target]))
      const checks = Object.fromEntries(post.map(p => [p.id,p.expected]))
      emit('ST',path,path,'ACCEPT',{...t.before,targets},{status:t.to,...checks})
      const repeat = t.repeatCall
      if (repeat) emit('ST','repeat:'+path,path,'CHECK_EFFECT',
        {after:t.to,target:repeat.target,prior:checks},{[repeat.id]:repeat.expected})
    }
    for (const path of r.unknownTransitions ?? []) emit('ST',path,path,unknown)
  }
  const patterns = {}
  for (const code of Object.keys(catalog)) {
    const reason = model.notApplicable?.[code]
    const status = gaps[code].length ? 'unassessed' : used.has(code) ? 'applicable' :
      reason ? 'not-applicable' : 'unassessed'
    patterns[code] = {status,reason:status==='not-applicable'?reason:
      status==='unassessed'?sorted(gaps[code].length?gaps[code]:['MISSING_METADATA']):undefined}
  }
  if (new Set(candidates.map(c=>c.id)).size !== candidates.length) throw Error('Duplicate candidate ID')
  return canonical({domain:model.domain,candidates:candidates.sort((a,b)=>order(a.id,b.id)),
    patternReport:{patterns,issues:sorted(issues)}})
}
