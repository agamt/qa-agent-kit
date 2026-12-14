import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { openContext, login } from './auth.mjs';
import { observe } from './collector.mjs';
import { publicUI, endpoint, schema, keyNames } from './sanitizer.mjs';
import { assertObservation } from './asserter.mjs';
import { makeMap, diff, serialize } from './mapper.mjs';

const reasons = new Set(['PASS','ASSERTION_FAILED','OBSERVATION_INCONCLUSIVE','SCOPE_NOT_FOUND','SCOPE_AMBIGUOUS','FRAME_INACCESSIBLE','INVALID_AUTH','AUTH_STORAGE_STATE_MISSING','MUTATION_GATED','UNSUPPORTED_MAP_VERSION','INVALID_MAP','PLAYWRIGHT_UNAVAILABLE','INTERRUPTED']);
export const safeReason = err => reasons.has(err?.message) ? err.message : 'RUN_ERROR';
export const exitFor = reason => reason === 'PASS' ? 0 : ['OBSERVATION_INCONCLUSIVE','FRAME_INACCESSIBLE','SCOPE_AMBIGUOUS'].includes(reason) ? 2 : 1;
const actions = new Set(['click','type','select','check','uncheck','press','hover','scroll']);
function locate(base, selector) {
  const role = /^getByRole\(['"]([^'"]+)['"],\s*\{\s*name:\s*['"]([^'"]+)['"]\s*\}\)$/.exec(selector);
  if (role) return base.getByRole(role[1],{name:role[2],exact:true});
  const by = /^(getByLabel|getByPlaceholder|getByText)\(['"]([^'"]+)['"]\)$/.exec(selector);
  return by ? base[by[1]](by[2],{exact:true}) : base.locator(selector);
}
async function unique(locator) {
  const count = await locator.count();
  if (count !== 1) throw new Error(count ? 'SCOPE_AMBIGUOUS' : 'SCOPE_NOT_FOUND');
  return locator;
}
/** Own all browser resources, step attribution and artifact writes for one run. */
export async function run(flow, opts) {
  const out = path.resolve(opts.out || path.join(os.tmpdir(),'qa-kit-ui-scout'));
  await fs.mkdir(out,{recursive:true});
  const dir = await fs.mkdtemp(path.join(out,'run-'));
  const write = (name,obj) => fs.writeFile(path.join(dir,name),serialize(obj),{flag:'wx'});
  const cleanup = [], net = [], err = [], pending = new Set(), owners = new WeakMap();
  let stepIndex = 0, code = 'PASS', page, currentScope, lastMap, activeFrame;
  const release = async () => {
    while (cleanup.length) {
      try { await cleanup.pop()(); } catch { code = 'CLEANUP_FAILED'; }
    }
  };
  let interrupted = false;
  const stop = () => { interrupted = true; void page?.context().close().catch(()=>{}); };
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,stop);
  const capture = async scope => {
    const observation = await scope.evaluate(observe);
    if (pending.size) {
      let timer;
      try {
        await Promise.race([Promise.allSettled([...pending]), new Promise(resolve => {
          timer = setTimeout(resolve, Math.min(opts.timeout,1500));
        })]);
      } finally { clearTimeout(timer); }
    }
    const map = makeMap(observation,publicUI(observation),net,err);
    return {observation,map};
  };
  try {
    const req = createRequire(path.resolve(opts['pw-root'] || process.env.PW_ROOT || process.cwd(),'package.json'));
    let chromium;
    try { ({chromium} = req('playwright')); } catch { throw new Error('PLAYWRIGHT_UNAVAILABLE'); }
    const channel = opts.channel === 'auto' ? undefined : opts.channel;
    const context = await openContext(chromium,flow.auth || {},{headless:!opts.headed,channel},opts.viewport,cleanup);
    page = await context.newPage();
    page.setDefaultTimeout(opts.timeout);
    page.on('request',r=>owners.set(r,stepIndex));
    page.on('requestfailed',r=>err.push({kind:'requestfailed',step:owners.get(r)}));
    page.on('pageerror',()=>err.push({kind:'pageerror',step:stepIndex}));
    page.on('console',m=>{if(m.type()==='error') err.push({kind:'console',step:stepIndex});});
    page.on('response',res=>{
      const r=res.request(), step=owners.get(r);
      if(res.status()>=400) err.push({kind:'http',st:res.status(),step});
      if (!['xhr','fetch'].includes(r.resourceType())) return;
      const row={method:r.method(),path:endpoint(res.url()),st:res.status(),step,q:keyNames(new URL(res.url()).searchParams.keys())};
      const requestBody=r.postDataBuffer();
      if (requestBody && requestBody.length <= 524288 && r.headers()['content-type']?.includes('json')) {
        try { row.req=schema(JSON.parse(requestBody.toString('utf8'))); }
        catch { row.req='unavailable'; }
      }
      net.push(row);
      const headers=res.headers(), size=Number(headers['content-length']);
      if (!headers['content-type']?.includes('json') || !(size>0 && size<=524288)) return;
      const task=res.json().then(body=>{row.res=schema(body);}).catch(()=>{});
      pending.add(task); task.finally(()=>pending.delete(task));
    });
    for (const step of flow.steps) {
      stepIndex++;
      if(interrupted) throw new Error('INTERRUPTED');
      currentScope=undefined; lastMap=undefined; activeFrame=undefined;
      let base=page;
      if(step.frame) {
        const frameElement = locate(page,step.frame);
        if (await frameElement.count() > 1) throw new Error('SCOPE_AMBIGUOUS');
        if (!await frameElement.count()) throw new Error('FRAME_INACCESSIBLE');
        const el=await frameElement.elementHandle();
        base=await el?.contentFrame();
        if(!base || base.isDetached()) throw new Error('FRAME_INACCESSIBLE');
        activeFrame=base;
      }
      const within=step.within || (step.action==='goto' ? undefined : opts.within);
      currentScope=within ? await unique(locate(base,within)) : base.locator('body');
      const loc=step.selector ? locate(within ? currentScope : base,step.selector) : currentScope;
      const action=step.action;
      if(actions.has(action)) {
        if(process.env.TARGET_ENV!=='local' && process.env.ALLOW_MUTATION!=='true')
          throw new Error('MUTATION_GATED');
        const perform=async()=>{
          if(action==='type') return step.pressKeys ? loc.pressSequentially(step.text) : loc.fill(step.text);
          if(action==='select') return loc.selectOption(step.value);
          if(action==='press') return loc.press(step.key);
          if(action==='scroll') return loc.scrollIntoViewIfNeeded();
          return loc[action]();
        };
        if(step.waitForResponse) await Promise.all([page.waitForResponse(r=>r.url().includes(step.waitForResponse)),perform()]);
        else await perform();
      } else if(action==='goto') {
        await page.goto(step.url,{waitUntil:step.waitUntil || 'load'});
        await login(page,flow.auth || {});
      } else if(action==='dumpMap' || action==='probe') {
        if(action==='probe') currentScope=await unique(loc);
        const {observation,map}=await capture(currentScope);
        lastMap=map;
        if(action==='probe') await write(step.file || '_probe.json',{probeSchemaVersion:1,ui:map.ui});
        else {
          await write(step.file || '_map.json',map);
          if(step.compareTo) await write(step.deltaFile || '_delta.json',diff(JSON.parse(await fs.readFile(path.join(dir,step.compareTo),'utf8')),map));
        }
        const result=assertObservation(observation,step);
        if(result!=='PASS') throw new Error(result);
      } else if(action==='screenshot') {
        if(!opts['no-screenshot']) {
          const masks=['input[type=password]','[autocomplete*="cc-"]','[data-sensitive]',...opts.mask,...(step.mask || [])];
          await page.screenshot({path:path.join(dir,step.file || '00-overview.png'),mask:page.frames().flatMap(f=>masks.map(s=>f.locator(s))),fullPage:!!step.fullPage});
        }
      } else if(action==='waitForSelector') await loc.waitFor({state:step.state || 'visible'});
      else if(action==='waitForText') await loc.getByText(step.text).first().waitFor();
      else if(action==='waitForURL') await page.waitForURL(u=>u.href.includes(step.urlPart));
      else if(action==='waitForResponse') await page.waitForResponse(r=>r.url().includes(step.urlPart));
      else if(action==='settle') await page.waitForLoadState('domcontentloaded');
    }
    if(opts.pause) await page.pause();
    if(opts['export-state']) {
      console.error('EXPORT_AUTH_STATE: keep the requested credential file private.');
      await context.storageState({path:opts['export-state']});
    }
  } catch(e) {
    code=interrupted ? 'INTERRUPTED' : activeFrame?.isDetached() ? 'FRAME_INACCESSIBLE' : safeReason(e);
    if(page) {
      // Do not fall back to page-wide evidence after scope resolution fails.
      if (!lastMap && currentScope && await currentScope.count().catch(()=>0) === 1)
        lastMap = await capture(currentScope).then(result=>result.map).catch(()=>undefined);
      const map=lastMap || {schemaVersion:2,meta:{complete:false,truncated:false,reasons:[code]},ui:{interactive:[],data:{tables:[],lists:[]},feedback:[],modals:[]},net:[],err:[]};
      await write('_failure.map.json',map);
      await write('_failure-probe.json',{probeSchemaVersion:1,ui:map.ui,reasonCode:code});
    }
  } finally {
    try {await release();} finally {
      for(const signal of ['SIGINT','SIGTERM']) process.off(signal,stop);
    }
  }
  await write('_summary.json',{schemaVersion:2,reasonCode:code,exitCode:exitFor(code),stepIndex});
  console.log(path.basename(dir),code);
  return exitFor(code);
}
