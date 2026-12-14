import { readFileSync } from 'node:fs'
import { generate } from './generate.mjs'
import { audit } from './audit.mjs'

const read = file => JSON.parse(readFileSync(file,'utf8'))
const local = file => read(new URL(file,import.meta.url))
const [domain,mode,scenarioFile] = process.argv.slice(2)
if (!['checkout','leave'].includes(domain) || !['--audit','--json',undefined].includes(mode))
  throw Error('Usage: node run.mjs checkout|leave [--json | --audit [scenarios.json]]')
const output = generate(local('facts/'+domain+'.facts.json'))
if (mode==='--json') console.log(JSON.stringify(output,null,2))
else if (mode==='--audit') console.log(JSON.stringify({
  patternReport:output.patternReport,
  obligationReport:audit(output,scenarioFile ? read(scenarioFile) : [],local('obligations-key.json'))
},null,2))
else {
  console.log(JSON.stringify(output.patternReport))
  for (const c of output.candidates)
    console.log(c.id,c.defaultLayer,c.value,JSON.stringify(c.requiredAssertions))
}
