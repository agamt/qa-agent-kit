import { isDeepStrictEqual as equal } from 'node:util'
import { unknown } from './generate.mjs'

const labels = {P:'presence',EP:'ep',DT:'decision',ST:'transition'}
function keyFor(c) {
  return [c.field,labels[c.code] ?? c.id.split(':')[0].slice(4).toLowerCase(),
    c.code==='BVA' ? c.value : c.role].join('/')
}

// Only the offline evaluator receives the reference answers.
function compare(candidates, key, designed) {
  const index = new Map(candidates.map(c => [keyFor(c),c]))
  const missing = [], uncovered = []
  let total = 0
  for (const [field,patterns] of Object.entries(key))
    for (const [pattern,cases] of Object.entries(patterns))
      for (const [role,expected] of Object.entries(cases)) {
        const c = index.get([field,pattern,role].join('/'))
        const assertions = typeof expected === 'string' ? {outcome:expected} : expected
        for (const [name,value] of Object.entries(assertions)) {
          total++
          const label = [field,pattern,role,name].join('/')
          if (!equal(c?.requiredAssertions[name],value)) missing.push(label)
          else if (!designed.has(c.id)) uncovered.push(label)
        }
      }
  return {total,missing,uncovered}
}

export function audit(result, scenarios=[], key) {
  const known = result.candidates.filter(c=>c.expectedOutcome!==unknown)
  const questions = result.candidates.filter(c=>c.expectedOutcome===unknown).map(c=>c.id)
  const designed = new Set(), stale = [], missing = []
  let executed = 0, passed = 0
  for (const c of known) {
    const linked = scenarios.filter(s=>s.id===c.id)
    const current = linked.filter(s=>s.specFingerprint===c.specFingerprint)
    if (linked.length && !current.length) {
      stale.push({id:c.id,reason:'STALE_COVERAGE'})
      continue
    }
    const absent = s => Object.keys(c.requiredAssertions)
      .filter(k=>!equal(s.assertions?.[k],c.requiredAssertions[k]))
    const valid = current.filter(s=>!absent(s).length)
    if (!valid.length) {
      missing.push({id:c.id,assertions:absent(current[0] ?? {})})
      continue
    }
    designed.add(c.id)
    const runs = valid.filter(s=>['pass','fail'].includes(s.result))
    if (runs.length) executed++
    if (runs.length && runs.every(s=>s.result==='pass')) passed++
  }
  return {known:known.length,designed:designed.size,executed,passed,stale,missing,questions,
    reference:key ? compare(known,key[result.domain],designed) : undefined}
}
