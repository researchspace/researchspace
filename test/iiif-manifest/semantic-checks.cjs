/* Semantic assertions derived from the fixture notes, plus cases not encoded in the initial 79. */
module.exports=({assert,extra,p,mutate,parse,baseline,leafBodies})=>{
  const first=r=>r.manifest.canvases[0];
  const has=(r,code)=>r.diagnostics.some(d=>d.code===code);
  for(const v of [2,3]) {
    extra(`v${v}: multilingual preservation`,()=>{
      const labels=p(`v${v}-multilingual-label`).manifest.label;
      assert.deepEqual(labels.en,v===3?['Painting','Alternate title']:['Painting']);assert.deepEqual(labels.el,['Πίνακας']);
    });
    extra(`v${v}: extension decoys ignored`,()=>{
      const r=p(`v${v}-extensions-and-decoys`);
      assert.equal(first(r).paintings.length,1);assert(r.raw['ex:research']);
      assert.equal(first(r).paintings[0].bodies[0].services[0].id,'https://fixtures.example.org/image');
      assert(!r.diagnostics.some(d=>d.severity==='error'));
    });
    extra(`v${v}: label fallback`,()=>{assert.deepEqual(p(`v${v}-missing-label`).manifest.label.none,['Untitled manifest']);});
    extra(`v${v}: missing identity cannot annotate`,()=>{
      const c=first(p(`v${v}-missing-canvas-id`));assert.equal(c.id,undefined);assert.equal(c.annotationEligibility,'blocked');
    });
    extra(`v${v}: duplicate identity blocks both entries`,()=>{
      assert(p(`v${v}-duplicate-canvas-id`).manifest.canvases.every(c=>c.annotationEligibility==='blocked'));
    });
    extra(`v${v}: geometry not inferred`,()=>{
      const c=first(p(`v${v}-missing-canvas-dimensions`));assert.equal(c.width,undefined);assert.equal(c.height,undefined);assert.equal(c.annotationEligibility,'blocked');
    });
    extra(`v${v}: partial failure isolated`,()=>{
      const cs=p(`v${v}-one-broken-one-good-canvas`).manifest.canvases;
      assert.equal(cs[0].annotationEligibility,'blocked');assert.equal(cs[1].annotationEligibility,'requires-viewer-check');
    });
    extra(`v${v}: unknown service retained`,()=>{assert.equal(first(p(`v${v}-unknown-service`)).paintings[0].bodies[0].services[0].kind,'unknown');});
    extra(`v${v}: unsafe metadata remains text`,()=>{
      const value=p(`v${v}-unsafe-metadata-html`).manifest.metadata[0].value;
      assert(Object.values(value).flat().some(t=>t.includes('<script>'))); // never inserted into DOM by parser
    });
    extra(`v${v}: supplementary references distinct`,()=>{
      const c=first(p(`v${v}-external-supplementary-annotations`));assert.equal(c.supplementary.length,1);assert.equal(c.paintings.length,1);
    });
    extra(`v${v}: empty body list blocks annotations`,()=>{
      const r=mutate(v,d=>{const a=v===3?d.items[0].items[0].items[0]:d.sequences[0].canvases[0].images[0];a[v===3?'body':'resource']=[];});
      assert.equal(first(r).annotationEligibility,'blocked');
    });
  }
  extra('sequence selection preserves order and all sequences',()=>{
    const r=p('v2-multiple-sequences');assert.equal(r.manifest.sequences.length,2);
    const selected=parse(r.rawText,{sequenceIndex:1});assert.equal(selected.manifest.canvases[0].id,'https://fixtures.example.org/canvas/2');
    assert.equal(parse(r.rawText,{sequenceIndex:20}).status,'rejected');
  });
  extra('choice is not composition',()=>{
    const body=first(p('v3-choice')).paintings[0].bodies[0];assert.equal(body.kind,'choice');assert.equal(body.options.length,2);
    assert(first(p('v3-composite-two-images')).paintings.every(a=>a.bodies[0].kind==='image'));
  });
  extra('body arrays preserve all bodies',()=>{assert.equal(first(p('v3-body-array')).paintings[0].bodies.length,2);});
  extra('authentication separate from image service',()=>{
    assert.deepEqual(first(p('v3-services-auth-before-image')).paintings[0].bodies[0].services.map(s=>s.kind),['authentication','image']);
  });
  extra('unsupported selector blocks annotation without losing selector',()=>{
    const c=first(p('v3-unknown-selector'));assert.equal(c.annotationEligibility,'blocked');assert.equal(c.paintings[0].targets[0].selector.type,'CustomSelector');
  });
  extra('unsupported video retained',()=>{const b=first(p('v3-non-image-painting')).paintings[0].bodies[0];assert.equal(b.kind,'unsupported');assert.equal(b.raw.duration,20);});
  extra('external pages are references, not empty pages',()=>{
    for(const id of ['v3-external-painting-page','v3-external-page-404']){
      const c=first(p(id));assert.equal(c.paintingPages[0].state,'reference');assert.equal(c.annotationEligibility,'blocked');
    }
    assert.equal(first(p('v3-empty-canvas')).paintings.length,0);
  });
  extra('unsafe image URL excluded from model',()=>{
    const b=first(p('v3-unsafe-image-url')).paintings[0].bodies[0];assert.equal(b.id,undefined);assert.equal(b.services[0].kind,'image');
  });
  extra('relative identifiers resolve only with explicit base',()=>{
    const c=first(p('v3-relative-id-with-base'));assert.equal(c.id,'https://fixtures.example.org/canvas/1');assert.equal(c.paintings[0].targets[0].canvasId,c.id);
  });
  extra('nested duplicate and escaped-equivalent keys',()=>{
    assert(has(parse('{"x":{"a":1,"\\u0061":2}}'),'DUPLICATE_JSON_KEY'));
    assert(has(parse('{"id":"a","id":"b"}'),'DUPLICATE_JSON_KEY'));
    assert(!has(parse('{"a":{"id":1},"b":{"id":2}}'),'DUPLICATE_JSON_KEY'));
  });
  extra('depth and size limits',()=>{
    assert(has(parse('['.repeat(150)+'0'+']'.repeat(150)),'INPUT_LIMIT_EXCEEDED'));
    assert(has(parse(JSON.stringify(baseline(3)),{maxCharacters:10}),'INPUT_LIMIT_EXCEEDED'));
    assert(has(parse(JSON.stringify(baseline(3)),{maxNodes:2}),'INPUT_LIMIT_EXCEEDED'));
  });
  extra('strict malformed numeric geometry is not repaired',()=>{
    const r=mutate(3,d=>d.items[0].width='1000',{mode:'strict'});assert(has(r,'INVALID_DIMENSION'));assert.equal(first(r).width,undefined);
  });
  extra('invalid root items do not throw',()=>{
    for(const items of [null,1,'items',[null],[5]]) {
      const r=mutate(3,d=>d.items=items);assert(['rejected','partial'].includes(r.status));
    }
  });
  extra('nested contexts cannot redefine core semantics',()=>{
    const r=mutate(3,d=>d.items[0]['@context']={width:'https://example.org/other'});assert.equal(r.status,'rejected');assert(has(r,'CORE_TERM_REDEFINED'));
  });
  extra('unknown explicit future version rejected',()=>{
    assert.equal(mutate(3,d=>d['@context']='http://iiif.io/api/presentation/99/context.json').status,'rejected');
  });
  extra('conflicting image service version is not selected',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].body.service[0]['@context']='http://iiif.io/api/image/2/context.json');
    assert(has(r,'SERVICE_VERSION_CONFLICT'));assert.equal(first(r).paintings[0].bodies[0].services[0].kind,'unknown');
  });
  extra('percent selector retains units',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].target+='\x23xywh=pct:10,20,30,40');
    assert.equal(first(r).paintings[0].targets[0].unit,'percent');
  });
  extra('non-painting annotations do not become image bodies',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].motivation='commenting');assert.equal(first(r).paintings.length,0);
  });
  extra('safe URL filtering cannot be bypassed by credentials',()=>{
    assert(has(mutate(3,d=>d.items[0].items[0].items[0].body.id='https://user:secret@example.org/image'),'UNSAFE_RESOURCE_URL'));
  });
  extra('empty target array blocks annotation',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].target=[]);
    assert.equal(r.status,'partial');assert(has(r,'EMPTY_TARGET'));assert.equal(first(r).annotationEligibility,'blocked');
  });
  extra('conflicting identifier aliases cannot choose silently',()=>{
    const r=mutate(3,d=>d.items[0]['@id']='https://fixtures.example.org/other');
    assert.equal(r.status,'partial');assert(has(r,'CONFLICTING_IDENTIFIERS'));assert.equal(first(r).id,undefined);
  });
  // Originally exercised with a SpecificResource body; those are now read through their source
  // (gaps/v3-specific-resource-body), so a TextualBody keeps this check on an unsupported inline body.
  extra('unsupported inline resource need not have an ID',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].body={type:'TextualBody',value:'Painted text',format:'text/plain'});
    assert.equal(r.status,'accepted');assert(has(r,'UNSUPPORTED_PAINTING_BODY'));
    assert(!has(r,'MISSING_BODY_ID'));assert.equal(first(r).annotationEligibility,'blocked');
  });
  extra('SpecificResource body is read through its source and keeps its selector',()=>{
    const selector={type:'FragmentSelector',value:'xywh=0,0,100,100'};
    const r=mutate(3,d=>d.items[0].items[0].items[0].body={type:'SpecificResource',source:{id:'https://fixtures.example.org/crop.jpg',type:'Image'},selector});
    const body=first(r).paintings[0].bodies[0];
    assert.equal(r.status,'accepted');assert(!has(r,'UNSUPPORTED_PAINTING_BODY'));assert(!has(r,'MISSING_BODY_ID'));
    assert.equal(body.kind,'image');assert.equal(body.id,'https://fixtures.example.org/crop.jpg');assert.deepEqual(body.selector,selector);
  });
  extra('SpecificResource body without an embedded source stays unsupported',()=>{
    const r=mutate(3,d=>d.items[0].items[0].items[0].body={type:'SpecificResource',source:'https://fixtures.example.org/crop.jpg'});
    assert(has(r,'UNSUPPORTED_PAINTING_BODY'));assert.equal(first(r).annotationEligibility,'blocked');
  });
  extra('pct: fragments are accepted with a warning, and refused in strict mode',()=>{
    const set=f=>d=>d.items[0].items[0].items[0].target='https://fixtures.example.org/canvas/1'+f;
    const loose=mutate(3,set('#xywh=pct:10,20,30,40'));
    assert(has(loose,'NONSTANDARD_FRAGMENT_UNIT'));assert.equal(first(loose).paintings[0].targets[0].unit,'percent');
    const strict=mutate(3,set('#xywh=pct:10,20,30,40'),{mode:'strict'});
    assert(has(strict,'UNSUPPORTED_SELECTOR'));
  });
  extra('v3 string labels are refused in strict mode',()=>{
    const r=mutate(3,d=>d.label='Plain',{mode:'strict'});
    assert(has(r,'INVALID_TEXT_VALUE'));assert(!has(r,'TEXT_VALUE_COERCED'));
  });
  extra('structural duplicate keys are still fatal in compatibility mode',()=>{
    const text=JSON.stringify(baseline(3)).replace('"width":1000','"width":1000,"width":2000');
    assert.notEqual(text,JSON.stringify(baseline(3)),'duplicate injected');
    assert.equal(parse(text,{mode:'compatibility'}).status,'rejected');
  });
  extra('inline contexts may still not set @base',()=>{
    const r=mutate(3,d=>d['@context']=['http://iiif.io/api/presentation/3/context.json',{'@base':'https://elsewhere.example.org/'}]);
    assert.equal(r.status,'rejected');assert(has(r,'CORE_TERM_REDEFINED'));
  });
  extra('2000 canvases retained in order',()=>{
    const cs=p('v3-large-2000-canvases').manifest.canvases;assert.equal(cs.length,2000);
    cs.forEach((c,i)=>assert.equal(c.id,`https://fixtures.example.org/canvas/${i}`));
  });
};
