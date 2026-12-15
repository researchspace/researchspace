/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from 'chai';
import * as SparqlJs from 'sparqljs';
import * as Immutable from 'immutable';

import { Rdf } from 'platform/api/rdf';
import { SparqlUtil } from 'platform/api/sparql';
import * as Forms from 'platform/components/forms';
import { LdpPersistence, RawSparqlPersistence } from 'platform/components/forms';
import {
  OARegionAnnotation, SemanticAnnotation, convertAnnotationToCompositeValue, storedSemanticAnnotation,
  semanticAnnotationKind, measuredByMode, annotationPlainText, modelForUpdate, mintSemanticEntities,
  withSemanticEntities, entityCreationModel, entityLabels, representedEntities, regionRelatedResources,
} from 'platform/data/iiif/LDPImageRegionService';
import { computeDisplayedRegionWithMargin } from 'platform/components/iiif/RegionFraming';
import {
  encodeSemanticParameter, ImageRegionFields, ImageRegionEntityFields, ImageRegionSemanticContext,
  ImageRegionPreservedEntities, ImageRegionRepresents, ImageRegionCreatePhysicalFeature,
  ImageRegionCreateDigitalMeasurement,
} from 'platform/data/iiif/ImageRegionSchema';

const CRM = 'http://www.cidoc-crm.org/cidoc-crm/';
const TYPE = 'http://www.researchspace.org/resource/system/vocab/resource_type/';
const D11 = 'http://www.cidoc-crm.org/extensions/crmdig/D11_Digital_Measurement_Event';
const IMAGE = 'http://example.com/image/1';
const REGION = 'http://example.com/region/1';

const PREFIXES = `
PREFIX crm: <${CRM}>
PREFIX crmsci: <http://www.cidoc-crm.org/extensions/crmsci/>
`;

const SAMPLING_SITE = { id: 'digitalSample', label: 'Sampling Site', iri: `${CRM}E26_Physical_Feature`, p2TypeIri: `${TYPE}sampling_site` };
const XRF_FEATURE = { id: 'measurement', label: 'Measurement', iri: D11, p2TypeIri: `${TYPE}measurement_xrf` };

function annotation(chars: string, semanticAnnotation?: SemanticAnnotation): OARegionAnnotation {
  return {
    '@id': REGION,
    resource: [{ '@type': 'dctypes:Text', chars }],
    on: [{
      full: IMAGE,
      selector: { default: { value: 'xywh=1,2,3,4' }, item: { value: '<svg/>' } },
    }],
    'http://www.researchspace.org/ontology/viewport': 'viewport',
    semanticAnnotation,
  };
}

function fieldValues(model: Forms.CompositeValue, fieldId: string): string[] {
  const state = model.fields.get(fieldId);
  return state ? state.values.map((v) => Forms.FieldValue.asRdfNode(v).value).toArray() : [];
}

/** The value of a parameter as the patterns read it (see parameter() in ImageRegionSchema). */
function parameter(value: string, name: string): string | undefined {
  const match = new RegExp(`^.*&${name}=([^&]*)&.*$`).exec(value);
  if (!match) {
    return undefined;
  }
  const escapes: Array<[string, string]> = [
    [' ', '%20'], ['&', '%26'], ['#', '%23'], ['<', '%3C'], ['>', '%3E'], ['"', '%22'],
    ['{', '%7B'], ['}', '%7D'], ['|', '%7C'], ['\\', '%5C'], ['^', '%5E'], ['`', '%60'], ['%', '%25'],
  ];
  return escapes.reduce((acc, [c, code]) => acc.split(code).join(c), match[1]);
}

describe('Image region semantic annotations', () => {
  // the namespace new IRIs are minted in (loaded from the platform in the application); restored
  // afterwards, as other tests depend on which prefixes are registered
  let registeredPrefixes: typeof SparqlUtil.RegisteredPrefixes;
  before(() => {
    registeredPrefixes = SparqlUtil.RegisteredPrefixes;
    SparqlUtil.init({
      ...(registeredPrefixes || {}),
      Default: 'http://www.researchspace.org/resource/',
      crm: CRM,
      crmsci: 'http://www.cidoc-crm.org/extensions/crmsci/',
    });
  });
  after(() => {
    SparqlUtil.init(registeredPrefixes as any);
  });

  it('encodes parameters so that they decode back, separators and percent signs included', () => {
    ['Façade / east', 'a&b=c#d', '100%20 x%26', 'back\\slash "q" {x}|^`<>'].forEach((text) => {
      const value = `${IMAGE}&label=${encodeSemanticParameter(text)}&type=x&`;
      expect(parameter(value, 'label')).to.equal(text);
    });
    expect(encodeSemanticParameter('two\nlines')).to.equal('two%20lines');
  });

  it('has insert and select patterns that parse as SPARQL', () => {
    const parser = new SparqlJs.Parser();
    [...ImageRegionFields, ...ImageRegionEntityFields].forEach((field) => {
      expect(() => parser.parse(PREFIXES + field.insertPattern), field.id).to.not.throw();
      expect(() => parser.parse(PREFIXES + field.selectPattern), field.id).to.not.throw();
    });
  });

  it('creates the resources independently of the region: no region IRI, no IRI minted in SPARQL', () => {
    ImageRegionEntityFields.forEach((field) => {
      expect(field.insertPattern, field.id).to.not.contain('$subject');
      expect(field.insertPattern, field.id).to.not.contain('STRUUID');
    });
  });

  it('tells the kind of entity from the mode', () => {
    expect(semanticAnnotationKind({ id: 'a', label: 'a', iri: 'http://www.researchspace.org/ontology/EX_Digital_Image_Region' }))
      .to.equal(undefined);
    expect(semanticAnnotationKind({ id: 'f', label: 'f', iri: `${CRM}E26_Physical_Feature` })).to.equal('physicalFeature');
    expect(semanticAnnotationKind(SAMPLING_SITE)).to.equal('samplingSite');
    expect(semanticAnnotationKind({ id: 'mark', label: 'm', iri: `${CRM}E37_Mark` })).to.equal('visualItem');
    expect(semanticAnnotationKind(XRF_FEATURE)).to.equal('digitalMeasurement');
  });

  it('tells what a measurement measures from the mode, not from a substring of any id', () => {
    expect(measuredByMode({ id: 'measurementFull', label: '', iri: D11 })).to.equal('object');
    expect(measuredByMode({ id: 'measurementSample', label: '', iri: D11 })).to.equal('sample');
    expect(measuredByMode({ id: 'measurement', label: '', iri: D11 })).to.equal('feature');
    expect(measuredByMode({ id: 'measurementFull', label: '', iri: D11, measures: 'feature' })).to.equal('feature');
  });

  it('labels with the text of the annotation, without its markup, paragraphs separated', () => {
    expect(annotationPlainText('<p>Site&nbsp;1 &amp; <b>2</b></p>')).to.equal('Site 1 & 2');
    expect(annotationPlainText('<p>first</p><p>second<br>third</p>')).to.equal('first second third');
  });

  it('mints new IRIs for the resources, with the templates of their forms, a set for each region', () => {
    const first = mintSemanticEntities({ mode: SAMPLING_SITE, context: { activityIri: 'http://example.com/a' } });
    const second = mintSemanticEntities({ mode: SAMPLING_SITE, context: { activityIri: 'http://example.com/a' } });
    expect(first.samplingSite).to.match(/\/sampling_site\/[0-9a-f-]{36}$/);
    expect(first.sampleTaking).to.match(/\/sample_taking\/[0-9a-f-]{36}$/);
    expect(first.sample).to.match(/\/sample\/[0-9a-f-]{36}$/);
    expect(first.samplingPlace).to.match(/\/place\/[0-9a-f-]{36}$/);
    expect(first.samplingSite).to.not.equal(second.samplingSite);
    const measurement = mintSemanticEntities({ mode: XRF_FEATURE, context: {} });
    expect(measurement.measurement).to.match(/\/digital_measurement\//);
    expect(measurement.feature).to.match(/\/measurement_site\//);
  });

  it('labels the resources from the region label, for creating and for renaming them', () => {
    const semantic = withSemanticEntities(annotation('x', { mode: XRF_FEATURE, context: {} })).semanticAnnotation;
    const labels = entityLabels(semantic, 'Spot 1');
    expect(labels[semantic.entities.measurement]).to.equal('XRF Measurement: Spot 1');
    expect(labels[semantic.entities.feature]).to.equal('Physical Feature: Spot 1');
    const mark = withSemanticEntities(annotation('x', { mode: { id: 'm', label: 'Mark', iri: `${CRM}E37_Mark` }, context: {} })).semanticAnnotation;
    expect(entityLabels(mark, 'Stamp')[mark.entities.visualItem]).to.equal('Mark: Stamp');
  });

  it('tells whose records show what a region saved: the region, its resources and its context', () => {
    const context = {
      examinationIri: 'http://example.com/examination/1',
      objectIri: 'http://example.com/object/1',
      activityIri: 'http://example.com/examination/1',
      annotationType: 'http://www.cidoc-crm.org/extensions/crmsci/S27_Observation',
    };
    const semantic = withSemanticEntities(annotation('x', { mode: XRF_FEATURE, context })).semanticAnnotation;
    expect(regionRelatedResources(Rdf.iri(REGION), semantic)).to.have.members([
      REGION, semantic.entities.measurement, semantic.entities.feature,
      'http://example.com/examination/1', 'http://example.com/object/1',
    ]);
    expect(regionRelatedResources(Rdf.iri(REGION), undefined), 'a plain region').to.deep.equal([REGION]);
  });

  it('keeps in the region only the region, its context and its links to what it represents', () => {
    const created = withSemanticEntities(annotation('<p>Spot 1</p>', { mode: XRF_FEATURE, context: { examinationIri: 'http://example.com/e' } }));
    const model = convertAnnotationToCompositeValue(created);
    const semantic = created.semanticAnnotation;
    expect(fieldValues(model, ImageRegionRepresents.id)).to.deep.equal([semantic.entities.measurement, semantic.entities.feature]);
    expect(JSON.parse(fieldValues(model, ImageRegionSemanticContext.id)[0])).to.deep.equal(semantic);
    expect(model.fields.keySeq().toArray()).to.not.include(ImageRegionCreateDigitalMeasurement.id);
  });

  it('creates the resources with a separate model: their IRIs, labels and the context', () => {
    const created = withSemanticEntities(annotation('Spot 1', {
      mode: { ...XRF_FEATURE, id: 'measurementFull' },
      context: { examinationIri: 'http://example.com/e', objectIri: 'http://example.com/o' },
    }));
    const value = fieldValues(entityCreationModel(created), ImageRegionCreateDigitalMeasurement.id)[0];
    expect(parameter(value, 'measurement')).to.equal(created.semanticAnnotation.entities.measurement);
    expect(parameter(value, 'measurementLabel')).to.equal('XRF Measurement: Spot 1');
    expect(parameter(value, 'measured')).to.equal('http://example.com/o');
    expect(parameter(value, 'examinationIri')).to.equal('http://example.com/e');
    expect(parameter(value, 'feature')).to.equal(undefined);
  });

  it('sends the creation of the resources as SPARQL inserts into the data graph', () => {
    const created = withSemanticEntities(annotation('Spot 1', { mode: XRF_FEATURE, context: { examinationIri: 'http://example.com/e' } }));
    const updates = RawSparqlPersistence.createFormUpdateQueries(
      Forms.FieldValue.empty, entityCreationModel(created), undefined, 'http://www.researchspace.org/resource/g/data'
    ).toArray();
    expect(updates.length).to.equal(1);
    const text = new SparqlJs.Generator().stringify(updates[0]);
    expect(text).to.contain('INSERT');
    expect(text).to.contain('<http://www.researchspace.org/resource/g/data>');
    expect(text).to.contain(created.semanticAnnotation.entities.measurement.replace(/^.*\//, ''));
  });

  it('saves a plain region, and creates nothing, for a sampling site with neither activity nor object', () => {
    const created = withSemanticEntities(annotation('Site', { mode: SAMPLING_SITE, context: {} }));
    expect(created.semanticAnnotation.entities).to.equal(undefined);
    expect(entityCreationModel(created)).to.equal(undefined);
    const model = convertAnnotationToCompositeValue(created);
    expect(fieldValues(model, ImageRegionSemanticContext.id)).to.deep.equal([]);
    expect(fieldValues(model, ImageRegionRepresents.id)).to.deep.equal([]);
  });

  it('reads the recorded mode, context and resources back; a mode needs its class, a context defaults to {}', () => {
    const created = withSemanticEntities(annotation('Site', { mode: SAMPLING_SITE, context: { activityIri: 'http://example.com/a' } }));
    expect(storedSemanticAnnotation(convertAnnotationToCompositeValue(created))).to.deep.equal(created.semanticAnnotation);

    const recorded = (json: string) => {
      const model = convertAnnotationToCompositeValue(annotation('x'));
      const fields = model.fields.set(ImageRegionSemanticContext.id, Forms.FieldState.set(Forms.FieldState.empty, {
        values: Immutable.List([Forms.FieldValue.fromLabeled({ value: Rdf.literal(json) })]),
      }));
      return storedSemanticAnnotation(Forms.CompositeValue.set(model, { fields }));
    };
    expect(recorded('{"mode":{"id":"m","label":"M","iri":"http://example.com/C"}}'))
      .to.deep.equal({ mode: { id: 'm', label: 'M', iri: 'http://example.com/C' }, context: {} });
    expect(recorded('{"mode":{"id":"m"}}')).to.equal(undefined);
    expect(recorded('not json')).to.equal(undefined);
  });

  describe('updating a region (Mirador\'s annotation has no mode)', () => {
    it('links again the same resources, and creates none', () => {
      const created = withSemanticEntities(annotation('Mark 1', {
        mode: { id: 'mark', label: 'Mark', iri: `${CRM}E37_Mark` }, context: { objectIri: 'http://example.com/o' },
      }));
      const initial = convertAnnotationToCompositeValue(created);
      const updated = modelForUpdate(annotation('Mark 1, moved'), initial);
      expect(fieldValues(updated, ImageRegionRepresents.id)).to.deep.equal(representedEntities(created.semanticAnnotation));
      expect(fieldValues(updated, ImageRegionPreservedEntities.id)).to.deep.equal([]);
    });

    it('keeps the entities of a region saved before the mode was recorded', () => {
      const initial = convertAnnotationToCompositeValue(annotation('Old region'));
      const model = modelForUpdate(annotation('Old region, moved'), initial);
      expect(fieldValues(model, ImageRegionPreservedEntities.id)).to.deep.equal(['true']);
    });
  });

  it('builds the CONSTRUCTs of the region fields with the region bound', () => {
    const parser = new SparqlJs.Parser();
    const generator = new SparqlJs.Generator();
    const persistence = new LdpPersistence();
    [ImageRegionRepresents, ImageRegionPreservedEntities, ImageRegionCreatePhysicalFeature].forEach((field) => {
      const insert = parser.parse(PREFIXES + field.insertPattern) as SparqlJs.Update;
      const constructs = persistence.createFieldConstructQueries(insert, [Rdf.iri(`${IMAGE}&label=x&`)], Rdf.iri(REGION)).toArray();
      expect(constructs.length, field.id).to.equal(1);
      const text = generator.stringify(constructs[0]);
      expect(text, field.id).to.not.match(/[?$]subject\b/);
      expect(text, field.id).to.not.match(/[?$]value\b/);
    });
  });

  it('frames a point with some of the image around it, in whole pixels, within the image', () => {
    const image = { width: 1000, height: 800 };
    const point = computeDisplayedRegionWithMargin({ x: 500.4, y: 400.6, width: 0, height: 0 } as any, image as any, 1, 0.1);
    expect([point.x, point.y, point.width, point.height]).to.deep.equal([420, 320, 161, 161]);
    const corner = computeDisplayedRegionWithMargin({ x: 0, y: 0, width: 100, height: 50 } as any, image as any, 1, 0.1);
    expect([corner.x, corner.y, corner.width, corner.height]).to.deep.equal([0, 0, 200, 150]);
    const outside = computeDisplayedRegionWithMargin({ x: 5000, y: 10, width: 10, height: 10 } as any, image as any, 1, 0.1);
    expect([outside.x, outside.y, outside.width, outside.height]).to.deep.equal([0, 0, 1000, 800]);
  });
});
