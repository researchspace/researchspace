#!/usr/bin/env node
/* Compile only the isolated Stage A modules, then run real parser calls on all fixtures. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const compiler = process.env.IIIF_TEST_TYPESCRIPT || require.resolve('typescript/bin/tsc', {paths: [root]});
const build = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-iiif-test-'));
try {
  const compilation = spawnSync(process.execPath, [compiler, '-p', path.join(__dirname, 'tsconfig.json'), '--outDir', build], {stdio:'inherit'});
  if (compilation.status !== 0) { process.exitCode = 1; }
  else { run(require(path.join(build, 'ManifestParser.js')).parseManifest); }
} finally { fs.rmSync(build, {recursive:true, force:true}); }

function subset(want, got, pointer='') {
  if (Array.isArray(want)) {
    assert(Array.isArray(got), pointer+' must be array'); assert.equal(got.length, want.length, pointer+' length');
    want.forEach((v,i)=>subset(v,got[i],pointer+'/'+i));
  } else if (want !== null && typeof want === 'object') {
    assert(got !== null && typeof got === 'object',pointer+' must be object');
    Object.keys(want).forEach(k=>subset(want[k],got[k],pointer+'/'+k));
  } else { assert.deepEqual(got,want,pointer); }
}
function leafBodies(bodies) { return bodies.flatMap(b=>b.kind==='choice' ? leafBodies(b.options) : [b]); }
function project(result) {
  const m=result.manifest;
  if (!m) return {};
  const paintings=m.canvases.flatMap(c=>c.paintings);
  const bodies=leafBodies(paintings.flatMap(p=>p.bodies));
  const services=bodies.flatMap(b=>b.services).filter(s=>s.kind==='image');
  return {
    canvasIds:m.canvases.map(c=>c.id),
    canvasDimensions:m.canvases.map(c=>({width:c.width,height:c.height})),
    imageDimensions:bodies.filter(b=>b.kind==='image').map(b=>({width:b.width,height:b.height})),
    serviceIds:services.map(s=>s.id),serviceVersions:services.map(s=>s.version),
    sequenceCount:m.sequences.length,paintingCount:paintings.length,
    choiceOptionCount:paintings.flatMap(p=>p.bodies).filter(b=>b.kind==='choice').reduce((n,b)=>n+b.options.length,0),
    targetRectangles:paintings.flatMap(p=>p.targets).filter(t=>t.rectangle).map(t=>t.rectangle),
    targetUnits:paintings.flatMap(p=>p.targets).filter(t=>t.rectangle).map(t=>t.unit),
    manifestLabel:m.label,
    canvasEligibility:m.canvases.map(c=>c.annotationEligibility),
  };
}
function run(parse) {
  const fixtures=path.join(__dirname,'fixtures');
  const catalog=JSON.parse(fs.readFileSync(path.join(fixtures,'catalog.json'),'utf8'));
  const gapDir=path.join(fixtures,'gaps');
  const gapCatalog=JSON.parse(fs.readFileSync(path.join(gapDir,'catalog.json'),'utf8'));
  const results=[];const parsed=new Map();let requests=[];let failures=0;let extras=0;
  const known=[];const unexpectedPasses=[];
  const originalFetch=global.fetch;const originalXhr=global.XMLHttpRequest;
  global.fetch=(...args)=>{requests.push(String(args[0]));throw new Error('Network forbidden during pure parsing');};
  global.XMLHttpRequest=function(){requests.push('XMLHttpRequest');throw new Error('Network forbidden');};
  const transports=['node:http','node:https'].map(n=>require(n));
  const originalTransport=transports.map(t=>({get:t.get,request:t.request}));
  transports.forEach(t=>{t.get=t.request=()=>{requests.push('node HTTP');throw new Error('Network forbidden');};});
  const check=(name,fn,extra=false)=>{
    try{fn();if(extra)extras++;}
    catch(e){failures++;console.error('FAIL '+name+'\n'+e.stack);}
  };
  try {
    const runCase=(c,dir,label)=>{
      requests=[];
      const body=()=>{
        const input=fs.readFileSync(path.join(dir,c.input),'utf8');
        const started=performance.now();const result=parse(input,c.options);const elapsedMs=performance.now()-started;
        parsed.set(c.id,result);
        const actual={id:c.id,status:result.status,presentationVersion:result.presentationVersion || null,
          canvasCount:result.manifest ? result.manifest.canvases.length : null,diagnostics:result.diagnostics,
          networkDuringPureParse:[...requests],projection:project(result),elapsedMs};
        results.push(actual);
        assert.equal(actual.status,c.expected.status,`status: expected ${c.expected.status}, got ${actual.status} (${actual.diagnostics.filter(d=>d.severity==='error').map(d=>d.code).join(', ')||'no errors'})`);
        if(actual.status!=='rejected') assert.equal(actual.presentationVersion,c.expected.presentationVersion,'version');
        if(c.expected.canvasCount!==null) assert.equal(actual.canvasCount,c.expected.canvasCount,'canvas count');
        c.expected.diagnostics.forEach(d=>assert(actual.diagnostics.some(a=>Object.keys(d).every(k=>a[k]===d[k])),'missing diagnostic '+JSON.stringify(d)));
        (c.expected.forbiddenDiagnostics||[]).forEach(code=>{
          const hit=actual.diagnostics.find(a=>a.code===code);
          assert(!hit,'forbidden diagnostic '+JSON.stringify(hit));
        });
        subset(c.expected.projection || {},actual.projection,'projection');
        assert.deepEqual(requests,[],'Network attempts');assert.equal(result.rawText,input);
        if(result.raw!==undefined) assert.deepEqual(result.raw,JSON.parse(input),'original source preservation');
        assert.equal(Object.prototype.polluted,undefined);
        if(result.status==='accepted') assert(!result.diagnostics.some(d=>d.severity==='error'),'Accepted model contains errors');
      };
      if(!c.knownIssue){check(label,body);return;}
      // Known issue: the case states the intended behaviour and is expected to fail until fixed.
      try{body();}
      catch(e){known.push({id:label,issue:c.knownIssue,reason:String(e.message).split('\n')[0]});return;}
      failures++;unexpectedPasses.push(label);
      console.error('UNEXPECTED PASS '+label+': the known issue looks fixed; remove its knownIssue flag in fixtures/gaps/catalog.json.');
    };
    for (const c of catalog.cases) runCase(c,fixtures,c.id);
    for (const c of gapCatalog.cases) runCase(c,gapDir,'gaps/'+c.id);
    const p=id=>parsed.get(id);
    const baseline=v=>JSON.parse(fs.readFileSync(path.join(fixtures,`cases/v${v}-minimal-service/input.json`),'utf8'));
    const mutate=(v,fn,options)=>{const d=baseline(v);fn(d);return parse(JSON.stringify(d),options);};
    const extra=(name,fn)=>check(name,fn,true);
    const invariant=require('./semantic-checks.cjs');
    invariant({assert,extra,p,mutate,parse,baseline,leafBodies});
    extra('direct and prototype safety',()=>{
      for(const v of [2,3]) assert.equal(p(`v${v}-direct-image`).manifest.canvases[0].paintings[0].bodies[0].services.length,0);
      assert.equal(p('v3-prototype-keys').raw.__proto__.polluted,true);
      assert.equal({}.polluted,undefined);
    });
    assert.deepEqual(requests,[],'Targeted checks attempted networking');
  } finally {
    global.fetch=originalFetch;global.XMLHttpRequest=originalXhr;
    transports.forEach((t,i)=>Object.assign(t,originalTransport[i]));
  }
  const output=process.env.IIIF_TEST_RESULTS;
  if(output) fs.writeFileSync(output,JSON.stringify({fixtureCount:catalog.cases.length,gapCaseCount:gapCatalog.cases.length,additionalChecks:extras,failures,knownIssues:known,unexpectedPasses,results},null,2)+'\n');
  const gapGuards=gapCatalog.cases.length-known.length-unexpectedPasses.length;
  console.log(`${catalog.cases.length} fixture executions; ${gapCatalog.cases.length} gap cases (${gapGuards} guards); ${extras} additional checks passed; ${failures} failures.`);
  if(known.length){
    console.log(`${known.length} known issues (expected to fail until fixed):`);
    known.forEach(k=>console.log(`  - ${k.id}: ${k.reason}`));
  }
  const stress=results.find(r=>r.id==='v3-large-2000-canvases');if(stress)console.log(`2000-canvas parse: ${stress.elapsedMs.toFixed(1)} ms (informational).`);
  if(failures)process.exitCode=1;
}
