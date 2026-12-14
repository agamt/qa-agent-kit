import test from 'node:test'
import assert from 'node:assert/strict'
import checkout from './facts/checkout.facts.json' with {type:'json'}
import leave from './facts/leave.facts.json' with {type:'json'}
import key from './obligations-key.json' with {type:'json'}
import {generate,unknown} from './generate.mjs'
import {audit} from './audit.mjs'

const change = (base,fn) => {
  const copy = structuredClone(base)
  fn(copy)
  return generate(copy)
}
const values = r => r.candidates.filter(c=>c.code==='BVA').map(c=>c.value).sort((a,b)=>a-b)
const scenario = c => ({id:c.id,specFingerprint:c.specFingerprint,assertions:{...c.requiredAssertions}})
const find = (r,code,role) => r.candidates.find(c=>c.code===code && c.role===role)
for (const base of [checkout,leave]) {
  test(base.domain+' matches independent answers without credit for unrun tests',()=>{
    const r = generate(base)
    const a = audit(r,[],key)
    assert.deepEqual(a.reference.missing,[])
    assert.equal(a.reference.uncovered.length,a.reference.total)
    assert.deepEqual([a.designed,a.executed,a.passed],[0,0,0])
    const rows = r.candidates.map(scenario)
    rows[0].result='pass'
    rows[1].result='fail'
    const b = audit(r,rows,key)
    assert.deepEqual([b.designed,b.executed,b.passed],[a.known,2,1])
    assert.deepEqual(b.reference.uncovered,[])
    assert.ok(r.candidates.every(c=>c.expectedStatus===unknown))
  })
  test(base.domain+' stable after reversing fields and sources',()=>{
    const report = r=>JSON.stringify([r,audit(r,[],key)])
    const shuffled = change(base,m=>{
      m.facts.reverse()
      m.sources=Object.fromEntries(Object.entries(m.sources).reverse())
      for (const f of m.facts) f.rules=Object.fromEntries(Object.entries(f.rules).reverse())
    })
    assert.equal(report(generate(base)),report(shuffled))
  })
}
test('approved maximum overrides UI but equal authority conflict blocks inference',()=>{
  const r = generate(checkout)
  const issue = r.patternReport.issues.find(i=>i.type==='SOURCE_CONFLICT')
  assert.deepEqual(issue.claims.map(c=>c.value).sort((a,b)=>a-b),key.checks.checkoutConflict)
  assert.equal(find(r,'BVA','max').expectedOutcome,'ACCEPT')
  const conflict = change(checkout,m=>m.sources.ui.authority='approved-contract')
  assert.ok(conflict.patternReport.issues[0].unresolved)
  assert.deepEqual(values(conflict),[])
})
test('two-value and narrow boundaries retain roles',()=>{
  assert.deepEqual(values(change(checkout,m=>m.facts[0].rules.mode=2)),key.checks.twoValue)
  const r = change(checkout,m=>m.facts[0].rules.max=2)
  assert.deepEqual(values(r),key.checks.narrow)
  assert.deepEqual(find(r,'BVA','max').aliases,['min+1','max'])
})
test('zero balance differs from missing balance',()=>{
  const empty = change(leave,m=>m.seed.remainingBalance=0)
  assert.equal(empty.patternReport.issues[0].type,'NO_VALID_PARTITION')
  assert.deepEqual(Object.fromEntries(empty.candidates.filter(c=>c.code==='BVA')
    .map(c=>[c.value,c.expectedOutcome])),key.checks.empty)
  assert.ok(!find(empty,'EP','inside'))
  const absent = change(leave,m=>delete m.seed.remainingBalance)
  assert.deepEqual(values(absent),[])
  assert.equal(absent.patternReport.patterns.BVA.reason[0].reason,key.checks.missingBalance)
})
test('metadata loss and status hint never manufacture evidence',()=>{
  for (const [attr,code] of [['required','P'],['max','BVA'],['min','EP']]) {
    const r = change(checkout,m=>delete m.facts[0].rules[attr])
    assert.equal(r.patternReport.patterns[code].status,'unassessed')
  }
  const r = generate({facts:[],meta:{status:'ok',truncated:true}})
  assert.equal(audit(r).known,0)
  assert.ok(Object.values(r.patternReport.patterns).every(p=>p.status==='unassessed'))
  assert.ok(r.patternReport.issues.some(i=>i.type==='HINT_POSSIBLE_STATE_FIELD'))
})
test('promo ambiguity affects only eligible row',()=>{
  const r = change(checkout,m=>m.facts[2].rules.decision.promoAmbiguous=['11'])
  for (const promo of [true,false]) {
    const rows = r.candidates.filter(c=>c.code==='DT' && c.preconditions.promo===promo)
    assert.deepEqual(Object.fromEntries(rows.map(c=>[c.value,c.expectedOutcome])),
      promo ? key.checks.promo : key.checkout.coupon.decision)
  }
})
test('unspecified transition and null stay open',()=>{
  assert.deepEqual(generate(leave).candidates.filter(c=>c.expectedOutcome===unknown)
    .map(c=>c.field+':'+c.role),key.checks.unknown)
})
test('stable ID does not preserve stale coverage',()=>{
  const old = find(generate(checkout),'BVA','max')
  const r = change(checkout,m=>m.facts[0].rules.max=key.checks.changedMax)
  const current = find(r,'BVA','max')
  assert.equal(current.id,old.id)
  assert.notEqual(current.specFingerprint,old.specFingerprint)
  const a = audit(r,[scenario(old)])
  assert.equal(a.stale[0].reason,'STALE_COVERAGE')
  assert.equal(a.designed,0)
})
test('missing balance assertion loses credit despite matching ID and fingerprint',()=>{
  const r = generate(leave)
  const row = scenario(find(r,'ST','Approved->Cancelled'))
  delete row.assertions.quota_restored_once
  const a = audit(r,[row])
  assert.deepEqual(a.missing.find(g=>g.id===row.id).assertions,['quota_restored_once'])
  assert.equal(a.designed,0)
})
test('independent key exposes omitted reversal fact',()=>{
  const r = change(leave,m=>delete m.facts[2].rules.transitions[0].postconditions)
  assert.ok(r.patternReport.issues.some(i=>i.type==='UNSPECIFIED_REVERSAL_EFFECT'))
  assert.deepEqual(audit(r,[],key).reference.missing,
    ['status/transition/Approved->Cancelled/quota_restored_once'])
})
