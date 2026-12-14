import fs from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {run} from './lib/ui-scout/runner.mjs';
import {diff,serialize} from './lib/ui-scout/mapper.mjs';

const help = `UI Scout · schemaVersion 2
--discover URL | --flow FILE | --diff BASE CURRENT | --init-flow FILE | --help
--within CSS --wait-for CSS --out DIR --pw-root DIR --timeout MS --viewport WxH
--channel NAME --headed --pause --storage-state FILE --export-state FILE
--screenshot --no-screenshot --mask CSS (repeatable)
Exit 0 pass, 1 failure, 2 inconclusive.`;
const boolean=['help','headed','pause','screenshot','no-screenshot'];
const strings=['discover','flow','diff','init-flow','within','wait-for','out','pw-root','timeout','viewport','channel','storage-state','export-state'];
const options=Object.fromEntries([...boolean.map(k=>[k,{type:'boolean'}]),...strings.map(k=>[k,{type:'string'}]),['mask',{type:'string',multiple:true,default:[]}]]);
const actionFields={
  goto:['url'],click:['selector'],type:['selector','text'],select:['selector','value'],check:['selector'],uncheck:['selector'],
  hover:['selector'],press:['key'],scroll:['selector'],dumpMap:[],probe:['selector'],screenshot:[],waitForSelector:['selector'],
  waitForURL:['urlPart'],waitForText:['text'],waitForResponse:['urlPart'],settle:[]
};
const errors=new Set(['INVALID_CLI','INVALID_FLOW','UNKNOWN_ACTION','EMPTY_FLOW_STEPS','UNSUPPORTED_FLOW_VERSION','UNSUPPORTED_MAP_VERSION','INVALID_MAP']);
function requireValue(condition,code='INVALID_FLOW') { if(!condition) throw new Error(code); }
const stringsOnly=v=>Array.isArray(v) && v.every(s=>typeof s==='string' && s.trim());
function validate(flow) {
  requireValue(flow?.schemaVersion===2,'UNSUPPORTED_FLOW_VERSION');
  requireValue(Array.isArray(flow.steps) && flow.steps.length,'EMPTY_FLOW_STEPS');
  for(const s of flow.steps) {
    requireValue(s && Object.hasOwn(actionFields,s.action),'UNKNOWN_ACTION');
    for(const field of actionFields[s.action]) requireValue(typeof s[field]==='string');
    for(const key of ['expectContains','expectNotContains','mask']) if(key in s) requireValue(stringsOnly(s[key]));
    for(const key of ['file','compareTo','deltaFile']) if(key in s) {
      requireValue(typeof s[key]==='string' && /^[\w-][\w.-]*$/.test(s[key]) && !/^_(?:summary|failure)/i.test(s[key]));
      requireValue(s[key].endsWith(s.action==='screenshot' ? '.png' : '.json'));
    }
    if(s.match) requireValue(['exact','substring'].includes(s.match));
    if(s.action==='goto') requireValue(/^https?:$/.test(new URL(s.url).protocol));
  }
  if(flow.auth?.mode==='sso-inline')
    requireValue(['loginUrlPart','successUrlPart','ssoButtonText'].every(k=>typeof flow.auth[k]==='string' && flow.auth[k]));
}
async function main() {
  let opts,positionals;
  try {({values:opts,positionals}=parseArgs({options,allowPositionals:true}));} catch {throw new Error('INVALID_CLI');}
  if(opts.help) {console.log(help);return 0;}
  requireValue(['discover','flow','diff','init-flow'].filter(k=>opts[k]).length===1 && positionals.length===(opts.diff ? 1 : 0),'INVALID_CLI');
  requireValue(!opts.pause || opts.headed,'INVALID_CLI');
  const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
  if(opts.diff) {
    const delta=diff(await read(opts.diff),await read(positionals[0]));
    console.log(serialize(delta));return delta.complete ? 0 : 2;
  }
  const starter={schemaVersion:2,steps:[{action:'goto',url:opts.discover || 'https://example.org'},{action:'dumpMap'}]};
  if(opts['init-flow']) {await fs.writeFile(opts['init-flow'],serialize(starter),{flag:'wx'});return 0;}
  const flow=opts.flow ? await read(opts.flow) : starter;
  if(opts.discover && opts['wait-for']) flow.steps.splice(1,0,{action:'waitForSelector',selector:opts['wait-for']});
  validate(flow);
  if(opts.screenshot && !flow.steps.some(step=>step.action==='screenshot')) flow.steps.push({action:'screenshot'});
  if(opts.flow && flow.auth) for(const key of ['storageState','profileDir']) {
    if(flow.auth[key]) flow.auth[key]=path.resolve(path.dirname(opts.flow),flow.auth[key]);
  }
  if(opts['storage-state']) flow.auth={mode:'storage-state',storageState:path.resolve(opts['storage-state'])};
  opts.timeout=Number(opts.timeout ?? 30000);
  requireValue(Number.isSafeInteger(opts.timeout) && opts.timeout>0,'INVALID_CLI');
  const vp=opts.viewport || flow.viewport || 'desktop';
  const size=({desktop:'1366x768','desktop-wide':'1440x900',mobile:'390x844'})[vp] || vp;
  requireValue(/^\d{1,5}x\d{1,5}$/.test(size),'INVALID_CLI');
  const [width,height]=size.split('x').map(Number);
  requireValue(width && height,'INVALID_CLI');opts.viewport={width,height};
  return run(flow,opts);
}
try {process.exitCode=await main();}
catch(e) {console.error(errors.has(e.message) ? e.message : 'INPUT_OR_IO_ERROR');process.exitCode=1;}
