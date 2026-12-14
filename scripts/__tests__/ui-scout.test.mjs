import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {assertObservation} from '../lib/ui-scout/asserter.mjs';
import {diff} from '../lib/ui-scout/mapper.mjs';

const scripts=fileURLToPath(new URL('../',import.meta.url));
const email='demo@example.test', encoded=encodeURIComponent(email);
test('semantic diff separates data, structure, partial coverage and repeated requests',()=>{
  const map={schemaVersion:2,meta:{complete:true,truncated:false},ui:{interactive:[],data:{tables:[{cols:['Total'],rows:2}],lists:[]},feedback:[],modals:[]},net:[{path:'/api/orders',st:200,step:1}],err:[]};
  const other=structuredClone(map);
  other.net.push({...other.net[0],step:2});
  assert.equal(diff(map,other).drift,'none');
  other.ui.data.tables[0].rows++;
  assert.equal(diff(map,other).drift,'data');
  other.ui.data.tables[0].cols.push('Date');
  assert.equal(diff(map,other).drift,'structure');
  other.meta.truncated=true;
  assert.equal(diff(map,other).drift,'partial');
});
test('partial evidence truth table',()=>{
  const o={complete:false,evidence:['present']};
  for(const [field,term,result] of [['expectContains','present','PASS'],['expectContains','absent','OBSERVATION_INCONCLUSIVE'],['expectNotContains','present','ASSERTION_FAILED'],['expectNotContains','absent','OBSERVATION_INCONCLUSIVE']])
    assert.equal(assertObservation(o,{[field]:[term]}),result);
});
test('copied CLI, real browser, failure artifacts and offline contracts',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'ui scout test '));
  t.after(()=>fs.rm(root,{recursive:true}));
  const copy=path.join(root,'portable scripts');
  await fs.cp(scripts,copy,{recursive:true});
  const cli=path.join(copy,'ui-scout.mjs');
  let index=0;
  async function invoke(args){
    const child=spawn(process.execPath,[cli,...args],{cwd:root,env:{...process.env,TARGET_ENV:'local'},stdio:['ignore','pipe','pipe']});
    let log='';
    for(const stream of [child.stdout,child.stderr]) stream.on('data',d=>log+=d);
    const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});
    return {code,log};
  }
  assert.equal((await invoke(['--help'])).code,0);
  const server=http.createServer((req,res)=>{
    if(req.url==='/login'){
      res.end('<button onclick="location.href=\'/signed\'">Sign in</button>');return;
    }
    if(req.url.startsWith('/api')) {
      const json=JSON.stringify({[email]:email,status:1});
      setTimeout(()=>{res.writeHead(req.url.includes('success') ? 200 : 503,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(json),'X-Test':email});res.end(json);},120);
      return;
    }
    if(req.url.startsWith('/redirect')){res.writeHead(302,{Location:'/PAY_OK?email='+encoded});res.end();return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<title>PAY_OK</title><section id="Approved">OK</section><aside>outside</aside>'+
      '<input type="password" style="position:fixed;left:0;top:0;width:20px;height:20px"><b id="secret" style="position:fixed;left:40px;top:0;width:20px;height:20px">PII</b>'+
      '<iframe style="display:none" srcdoc="<b>FRAME_ONLY</b>"></iframe>'+
      '<div aria-rowcount="900">visible</div><button id="load" onclick="fetch(\'/api?email='+encoded+'\')">Load</button>'+
      '<button id="good" onclick="fetch(\'/api/success?email='+encoded+'\')">Success</button>'+
      '<span id="'+email+'">'+email+'</span>'+
      '<div id="dense">'+Array.from({length:300},(_,i)=>'<button id="x'+i+'">項目 '+i+'</button>').join('')+
      '<button id="last">DENIED_UNIQUE</button></div><button id="remove" onclick="document.querySelector(\'#last\').remove()">Remove</button>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/redirect';
  async function flow(steps,expected,extra=[],auth) {
    const out=path.join(root,'out'+(++index)), input=path.join(root,'flow.json');
    await fs.writeFile(input,JSON.stringify({schemaVersion:2,auth,steps}));
    const result=await invoke(['--flow',input,'--out',out,'--timeout','3500',...extra]);
    assert.equal(result.code,expected,result.log);
    assert.ok(!result.log.includes(email) && !result.log.includes(encoded));
    const dirs=await fs.readdir(out).catch(()=>[]);
    if(!dirs.length)return result;
    const dir=path.join(out,dirs[0]), files={};
    for(const name of await fs.readdir(dir)){
      if(!name.endsWith('.json'))continue;
      const text=await fs.readFile(path.join(dir,name),'utf8');
      assert.ok(!text.includes(email) && !text.includes(encoded),name);
      files[name]=JSON.parse(text);
    }
    assert.equal(files['_summary.json'].exitCode,expected);
    return {files,dir};
  }
  const go={action:'goto',url}, map={action:'dumpMap',within:'#dense'};
  assert.match((await flow([],1)).log,/EMPTY_FLOW_STEPS/);
  assert.match((await flow([{action:'unknown'}],1)).log,/UNKNOWN_ACTION/);
  assert.equal((await flow([go],1,[],{mode:'storage-state',storageState:'missing.json'})).files['_summary.json'].reasonCode,'AUTH_STORAGE_STATE_MISSING');
  for(const term of ['Approved','PAY_OK','outside']){
    const {files}=await flow([go,{action:'dumpMap',within:'#Approved',expectContains:[term]}],1);
    assert.equal(files['_summary.json'].reasonCode,'ASSERTION_FAILED');
  }
  await flow([go,{action:'dumpMap',within:'#Approved',expectContains:['OK']}],0,[],{mode:'guest',storageState:'missing.json'});
  for(const [within,expected,reason] of [['#missing',1,'SCOPE_NOT_FOUND'],['button',2,'SCOPE_AMBIGUOUS']]){
    assert.equal((await flow([go,{action:'dumpMap',within}],expected)).files['_summary.json'].reasonCode,reason);
  }
  const dense=await flow([go,{...map,expectNotContains:['DENIED_UNIQUE']}],1);
  assert.equal(dense.files['_map.json'].meta.truncated,true);
  assert.ok(!JSON.stringify(dense.files['_map.json']).includes('DENIED_UNIQUE'));
  assert.ok((await fs.stat(path.join(dense.dir,'_map.json'))).size<=16384);
  await flow([go,{...map,expectNotContains:['項目 0']}],1);
  await flow([go,{action:'click',selector:'#remove'},{...map,expectNotContains:['DENIED_UNIQUE']}],0);
  await flow([go,{action:'dumpMap',expectNotContains:['absent']}],2);
  const failure=await flow([go,{action:'click',selector:'#load'},{action:'waitForResponse',urlPart:'/api'},
    {action:'probe',selector:'#Approved'},{action:'dumpMap',expectNotContains:['OK']}],1);
  for(const name of ['_summary.json','_failure.map.json','_failure-probe.json','_map.json','_probe.json'])assert.ok(failure.files[name]);
  assert.ok(failure.files['_map.json'].net.some(r=>r.step===2 && r.st===503));
  const timedOut=await flow([go,{action:'click',selector:'#good',waitForResponse:'/api/success'},
    {action:'waitForSelector',selector:'[aria-label="'+email+'"]'}],1);
  assert.ok(timedOut.files['_failure.map.json'].net.some(r=>r.st===200 && r.res?.otherFields));
  assert.ok(!(await fs.readdir(failure.dir)).some(f=>f.endsWith('.png')));
  const old=path.join(root,'old.json');await fs.writeFile(old,'{}');
  const rejected=await invoke(['--diff',old,old]);assert.equal(rejected.code,1);assert.match(rejected.log,/UNSUPPORTED_MAP_VERSION/);
  const baseline=path.join(dense.dir,'_map.json');
  assert.equal((await invoke(['--diff',baseline,baseline])).code,2);
  const frames=await flow([go,{action:'dumpMap',frame:'#gone'}],2);
  assert.equal(frames.files['_summary.json'].reasonCode,'FRAME_INACCESSIBLE');
  const noShot=await flow([go,{action:'screenshot'}],0,['--screenshot','--no-screenshot']);
  assert.ok(!(await fs.readdir(noShot.dir)).some(f=>f.endsWith('.png')));
  const shot=await flow([go,{action:'screenshot',mask:['#secret']}],0);
  const image=await fs.readFile(path.join(shot.dir,'00-overview.png'));
  const req=createRequire(path.resolve(process.env.PW_ROOT || process.cwd(),'package.json'));
  const browser=await req('playwright').chromium.launch();
  try {
    const page=await browser.newPage();
    const colors=await page.evaluate(async b64=>{
      const img=new Image(); img.src='data:image/png;base64,'+b64; await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      return [5,45].map(x=>[...ctx.getImageData(x,5,1,1).data]);
    },image.toString('base64'));
    assert.deepEqual(colors,[[255,0,255,255],[255,0,255,255]]);
  } finally {await browser.close();}
  const loginURL=new URL('/login',url).href;
  await flow([{action:'goto',url:loginURL},{action:'waitForURL',urlPart:'/signed'}],0,[],{
    mode:'sso-inline',loginUrlPart:'/login',successUrlPart:'/signed',ssoButtonText:'Sign in'
  });
  const profile=path.join(root,'profile'); await fs.mkdir(profile);
  const clones=async()=>(await fs.readdir(os.tmpdir())).filter(s=>s.startsWith('ui-scout-profile-')).sort();
  const before=await clones();
  await flow([go,{action:'dumpMap',within:'#missing'}],1,[],{mode:'persistent',profileDir:'profile'});
  assert.deepEqual(await clones(),before);
  const state=path.join(root,'state.json');
  await flow([go],0,['--export-state',state]);
  await flow([go],0,[],{mode:'storage-state',storageState:'state.json'});
});
