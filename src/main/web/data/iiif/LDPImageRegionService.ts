/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 * Copyright (C) 2015-2020, © Trustees of the British Museum
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

import * as Kefir from 'kefir';
import * as _ from 'lodash';
import * as SparqlJs from 'sparqljs';
import * as Immutable from 'immutable';

import { Rdf } from 'platform/api/rdf';
import * as JsonLd from 'platform/api/rdf/formats/JsonLd';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { LdpService } from 'platform/api/services/ldp';
import { invalidateCacheForResource } from 'platform/api/services/cache';

import * as Forms from 'platform/components/forms';
import { SparqlPersistence } from 'platform/components/forms/persistence/SparqlPersistence';

import { rso, crmdig } from '../vocabularies/vocabularies';

import {
  SubjectTemplate,
  ImageRegionType,
  ImageRegionLabel,
  ImageRegionBoundingBox,
  ImageRegionValue,
  ImageRegionViewport,
  ImageRegionIsPrimaryAreaOf,
  ImageRegionFields,
  ImageRegionSemanticContext,
  ImageRegionPreservedEntities,
  ImageRegionRepresents,
  ImageRegionEntityFields,
  ImageRegionCreatePhysicalFeature,
  ImageRegionCreateSamplingSite,
  ImageRegionCreateVisualItem,
  ImageRegionCreateDigitalMeasurement,
  encodeSemanticParameter,
} from './ImageRegionSchema';

const IIIF_PRESENTATION_CONTEXT = require('./ld-resources/iiif-context.json');
const ANNOTATION_FRAME = require('./ld-resources/annotation-frame.json');

export interface Region {
  annotation: OARegionAnnotation;
}

export interface OARegionAnnotation {
  '@id': string;
  resource: any | any[];
  on: ReadonlyArray<{
    full: string;
    selector: {
      default: { value: string };
      item: { value: string };
    };
  }>;
  'http://www.researchspace.org/ontology/viewport': string;
  /**
   * What the region represents, set when it is created; recorded with the region
   * (ImageRegionSemanticContext) and read back when it is updated.
   */
  semanticAnnotation?: SemanticAnnotation;
  /** the Mirador window the annotation was created in (not saved) */
  miradorWindowId?: string;
}

/** A semantic annotation mode of the viewer (semantic-annotation-mode of rs-iiif-mirador). */
export interface SemanticAnnotationMode {
  id: string;
  label: string;
  /** class of the entity the region represents */
  iri: string;
  /** crm:P2_has_type of that entity (for a measurement, its technique) */
  p2TypeIri?: string;
  /**
   * For a measurement mode, what it measures; by default a mode whose id ends with "Full" measures the
   * whole object, one ending with "Sample" a sample (sampleIri of the context), others a new feature
   * of the object.
   */
  measures?: 'object' | 'feature' | 'sample';
}

/**
 * The mode a region was created with and the context the page gave the viewer
 * (annotation-data-context: objectIri, activityIri, examinationIri, sampleIri, ...).
 */
export interface SemanticAnnotation {
  mode: SemanticAnnotationMode;
  context: { [key: string]: string };
  /** the resources created for the region, minted when it is created */
  entities?: SemanticEntities;
}

/** The IRIs of the resources created for a region, by role. */
export interface SemanticEntities {
  feature?: string;
  visualItem?: string;
  samplingSite?: string;
  sampleTaking?: string;
  sample?: string;
  samplingPlace?: string;
  measurement?: string;
}

export type SemanticAnnotationKind = 'physicalFeature' | 'visualItem' | 'samplingSite' | 'digitalMeasurement';

const CRM = 'http://www.cidoc-crm.org/cidoc-crm/';
const SAMPLING_SITE = 'http://www.researchspace.org/resource/system/vocab/resource_type/sampling_site';
const DIGITAL_MEASUREMENT = 'http://www.cidoc-crm.org/extensions/crmdig/D11_Digital_Measurement_Event';
const VISUAL_ITEM_CLASSES = [`${CRM}E36_Visual_Item`, `${CRM}E37_Mark`, `${CRM}E34_Inscription`];

/** Which entities a mode creates; undefined for a plain image region. */
export function semanticAnnotationKind(mode: SemanticAnnotationMode | undefined): SemanticAnnotationKind | undefined {
  if (!mode || !mode.iri) {
    return undefined;
  }
  if (mode.iri === DIGITAL_MEASUREMENT) {
    return 'digitalMeasurement';
  }
  if (mode.iri === `${CRM}E26_Physical_Feature`) {
    return mode.p2TypeIri === SAMPLING_SITE ? 'samplingSite' : 'physicalFeature';
  }
  if (VISUAL_ITEM_CLASSES.indexOf(mode.iri) >= 0) {
    return 'visualItem';
  }
  return undefined;
}

export function measuredByMode(mode: SemanticAnnotationMode): 'object' | 'feature' | 'sample' {
  if (mode.measures) {
    return mode.measures;
  }
  if (/Full$/.test(mode.id)) {
    return 'object';
  }
  if (/Sample$/.test(mode.id)) {
    return 'sample';
  }
  return 'feature';
}

/** The text of a Mirador annotation body (HTML), for labels. */
export function annotationPlainText(html: string): string {
  if (!html) {
    return '';
  }
  // paragraphs and line breaks are separated by a space, not joined
  const spaced = html.replace(/(<\/(?:p|div|li|h[1-6])>|<br\s*\/?>)/gi, '$1 ');
  let text: string;
  if (typeof DOMParser !== 'undefined') {
    text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent || '';
  } else {
    text = spaced.replace(/<(?:.|\n)*?>/gm, '');
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** The value of a semantic field: the image IRI followed by the parameters (see ImageRegionSchema). */
export function semanticFieldValue(imageIri: string, parameters: { [name: string]: string | undefined }): Rdf.Iri {
  // an empty value (e.g. an annotation without text) is passed too: the patterns read it as ""
  const encoded = Object.keys(parameters)
    .filter((name) => parameters[name] !== undefined && parameters[name] !== null)
    .map((name) => `&${name}=${encodeSemanticParameter(parameters[name])}`)
    .join('');
  return Rdf.iri(`${imageIri}${encoded}&`);
}

// the subject templates of the forms of these resources (heritage-science, riches)
const ENTITY_TEMPLATES: { [role in keyof SemanticEntities]: string } = {
  feature: '/physical_feature/{{UUID}}',
  visualItem: '/visual_item/{{UUID}}',
  samplingSite: '/sampling_site/{{UUID}}',
  sampleTaking: '/sample_taking/{{UUID}}',
  sample: '/sample/{{UUID}}',
  samplingPlace: '/place/{{UUID}}',
  measurement: '/digital_measurement/{{UUID}}',
};
const MEASUREMENT_SITE_TEMPLATE = '/measurement_site/{{UUID}}';

function mintIri(template: string): string {
  return Forms.generateSubjectByTemplate(template, undefined, undefined).value;
}

/** The IRIs of the resources a new region of this mode and context creates. */
export function mintSemanticEntities(semantic: SemanticAnnotation): SemanticEntities {
  const { mode, context } = semantic;
  switch (semanticAnnotationKind(mode)) {
    case 'physicalFeature':
      return { feature: mintIri(ENTITY_TEMPLATES.feature) };
    case 'visualItem':
      return context.objectIri
        ? { visualItem: mintIri(ENTITY_TEMPLATES.visualItem), feature: mintIri(ENTITY_TEMPLATES.feature) }
        : { visualItem: mintIri(ENTITY_TEMPLATES.visualItem) };
    case 'samplingSite':
      return {
        samplingSite: mintIri(ENTITY_TEMPLATES.samplingSite),
        sampleTaking: mintIri(ENTITY_TEMPLATES.sampleTaking),
        sample: mintIri(ENTITY_TEMPLATES.sample),
        samplingPlace: mintIri(ENTITY_TEMPLATES.samplingPlace),
      };
    case 'digitalMeasurement':
      return measuredByMode(mode) === 'feature'
        ? { measurement: mintIri(ENTITY_TEMPLATES.measurement), feature: mintIri(MEASUREMENT_SITE_TEMPLATE) }
        : { measurement: mintIri(ENTITY_TEMPLATES.measurement) };
    default:
      return {};
  }
}

/** The resources the region represents (its main representation of them). */
export function representedEntities(semantic: SemanticAnnotation | undefined): string[] {
  const entities = semantic && semantic.entities;
  if (!entities) {
    return [];
  }
  switch (semanticAnnotationKind(semantic.mode)) {
    case 'physicalFeature':
      return [entities.feature].filter(Boolean);
    case 'visualItem':
      return [entities.visualItem, entities.feature].filter(Boolean);
    case 'samplingSite':
      return [entities.samplingSite].filter(Boolean);
    case 'digitalMeasurement':
      return [entities.measurement, entities.feature].filter(Boolean);
    default:
      return [];
  }
}

/**
 * The resources whose records show what a region saved: the region, every resource created for it,
 * and the resources of its context (examination, activity, object, sample), which list those created.
 */
export function regionRelatedResources(region: Rdf.Iri, semantic: SemanticAnnotation | undefined): string[] {
  const entities = (semantic && semantic.entities) || {};
  const context = (semantic && semantic.context) || {};
  const contextIris = Object.keys(context)
    .filter((key) => /Iri$/.test(key) && key !== 'annotationType')
    .map((key) => context[key]);
  return _.uniq([region.value, ...Object.keys(entities).map((role) => (entities as any)[role]), ...contextIris])
    .filter((iri): iri is string => typeof iri === 'string' && /^https?:\/\//.test(iri));
}

/** The label of each resource created for the region, from the region's label. */
export function entityLabels(semantic: SemanticAnnotation, label: string): { [iri: string]: string } {
  const entities = semantic.entities || {};
  const labels: { [iri: string]: string } = {};
  const set = (iri: string | undefined, text: string) => {
    if (iri) {
      labels[iri] = text;
    }
  };
  switch (semanticAnnotationKind(semantic.mode)) {
    case 'physicalFeature':
      set(entities.feature, `Physical Feature: ${label}`);
      break;
    case 'visualItem': {
      // "Visual Item", "Mark", "Inscription"
      const typeName = semantic.mode.iri.replace(/^.*[\/#]E\d+_/, '').replace(/_/g, ' ');
      set(entities.visualItem, `${typeName}: ${label}`);
      set(entities.feature, `Physical Feature: ${label}`);
      break;
    }
    case 'samplingSite':
      set(entities.samplingSite, `${label} Sampling Site`);
      set(entities.sampleTaking, `${label} Sample Taking`);
      set(entities.sample, `${label} Sample`);
      set(entities.samplingPlace, `${label} Sampling Place`);
      break;
    case 'digitalMeasurement': {
      // XRF, RAMAN, ... from the technique type measurement_xrf, measurement_raman, ...
      const technique = /measurement_([^/#]+)$/.exec(semantic.mode.p2TypeIri || '');
      set(entities.measurement, technique ? `${technique[1].toUpperCase()} Measurement: ${label}` : `Digital Measurement: ${label}`);
      set(entities.feature, `Physical Feature: ${label}`);
      break;
    }
  }
  return labels;
}

/** The creation field of the annotation's mode and its value (see ImageRegionSchema). */
export function entityCreationField(
  annotation: OARegionAnnotation,
  label: string
): { field: Forms.FieldDefinition; value: Rdf.Iri } | undefined {
  const semantic = annotation.semanticAnnotation;
  const kind = semanticAnnotationKind(semantic && semantic.mode);
  if (!kind || !semantic.entities || !annotation.on || annotation.on.length === 0) {
    return undefined;
  }
  const { mode, context, entities } = semantic;
  const labels = entityLabels(semantic, label);
  const image = annotation.on[0].full;
  const labelOf = (iri?: string) => (iri ? labels[iri] : undefined);
  switch (kind) {
    case 'physicalFeature':
      return {
        field: ImageRegionCreatePhysicalFeature,
        value: semanticFieldValue(image, {
          feature: entities.feature, featureLabel: labelOf(entities.feature),
          p2Type: mode.p2TypeIri, objectIri: context.objectIri,
        }),
      };
    case 'visualItem':
      return {
        field: ImageRegionCreateVisualItem,
        value: semanticFieldValue(image, {
          visualItem: entities.visualItem, visualItemLabel: labelOf(entities.visualItem),
          type: mode.iri, p2Type: mode.p2TypeIri, objectIri: context.objectIri,
          feature: entities.feature, featureLabel: labelOf(entities.feature),
        }),
      };
    case 'samplingSite':
      return {
        field: ImageRegionCreateSamplingSite,
        value: semanticFieldValue(image, {
          activityIri: context.activityIri, objectIri: context.objectIri,
          samplingSite: entities.samplingSite, samplingSiteLabel: labelOf(entities.samplingSite),
          sampleTaking: entities.sampleTaking, sampleTakingLabel: labelOf(entities.sampleTaking),
          sample: entities.sample, sampleLabel: labelOf(entities.sample),
          samplingPlace: entities.samplingPlace, samplingPlaceLabel: labelOf(entities.samplingPlace),
        }),
      };
    case 'digitalMeasurement': {
      const measures = measuredByMode(mode);
      const measured = measures === 'object' ? context.objectIri : measures === 'sample' ? context.sampleIri : entities.feature;
      return {
        field: ImageRegionCreateDigitalMeasurement,
        value: semanticFieldValue(image, {
          measurement: entities.measurement, measurementLabel: labelOf(entities.measurement),
          type: mode.iri, p2Type: mode.p2TypeIri, examinationIri: context.examinationIri,
          objectIri: context.objectIri, measured,
          feature: entities.feature, featureLabel: labelOf(entities.feature),
        }),
      };
    }
  }
}

/**
 * A new region of a semantic mode, with the IRIs of the resources it creates; none for a sampling site
 * with neither the activity nor the object (it is saved as a plain region).
 */
export function withSemanticEntities(annotation: OARegionAnnotation): OARegionAnnotation {
  const semantic = annotation.semanticAnnotation;
  const kind = semanticAnnotationKind(semantic && semantic.mode);
  if (!kind || semantic.entities) {
    return annotation;
  }
  if (kind === 'samplingSite' && !semantic.context.activityIri && !semantic.context.objectIri) {
    return annotation;
  }
  return { ...annotation, semanticAnnotation: { ...semantic, entities: mintSemanticEntities(semantic) } };
}

/** The model that creates the resources of a new region (SPARQL persistence into the data graph). */
export function entityCreationModel(annotation: OARegionAnnotation): Forms.CompositeValue | undefined {
  const textResource = getAnnotationTextResource(annotation);
  const creation = entityCreationField(annotation, annotationPlainText(textResource ? textResource.chars : ''));
  if (!creation) {
    return undefined;
  }
  return {
    type: Forms.CompositeValue.type,
    subject: Rdf.iri(annotation['@id'] || 'urn:researchspace:new-image-region'),
    definitions: Immutable.Map<string, Forms.FieldDefinition>(ImageRegionEntityFields.map((field) => [field.id, field])),
    fields: Immutable.Map<string, Forms.FieldState>([
      [creation.field.id, Forms.FieldState.set(Forms.FieldState.empty, {
        values: Immutable.List<Forms.FieldValue>([Forms.FieldValue.fromLabeled({ value: creation.value })]),
      })],
    ]),
    errors: Forms.FieldError.noErrors,
  };
}

const PRIMARY_APPELLATION_TYPE = 'http://www.researchspace.org/resource/system/vocab/resource_type/primary_appellation';

/** A resource renamed with its region. */
export interface RenamedResource {
  iri: string;
  label: string;
}

/** What saving a region (created, edited or deleted in the viewer) changed. */
export interface RegionChange {
  region: Rdf.Iri;
  /** the resources whose records show what changed (see regionRelatedResources) */
  related: string[];
  /** the resources renamed with the region */
  renamed: RenamedResource[];
}

/**
 * Renames the resources created for a region, after its label changed: the primary appellation of
 * each one that still exists, in whichever graph it is. Gives those renamed, with their new labels.
 * The labels the platform cached for them are invalidated, so that pages show the new ones (the
 * update goes to the SPARQL endpoint, which, unlike form and LDP saves, leaves the caches as they are).
 */
export function renameSemanticEntities(
  semantic: SemanticAnnotation | undefined,
  label: string
): Kefir.Property<RenamedResource[]> {
  if (!semantic || !semantic.entities) {
    return Kefir.constant<RenamedResource[]>([]);
  }
  const labels = entityLabels(semantic, label);
  const iris = Object.keys(labels);
  if (iris.length === 0) {
    return Kefir.constant<RenamedResource[]>([]);
  }
  const values = iris.map((iri) => `(<${iri}> ${JSON.stringify(labels[iri])})`).join(' ');
  // Blazegraph: keep the written join order (from the few entities to their labels); its optimizer
  // otherwise starts from every primary appellation and the lookup takes seconds instead of milliseconds
  const where = `
    <http://www.bigdata.com/queryHints#Query> <http://www.bigdata.com/queryHints#optimizer> "None" .
    VALUES (?entity ?newLabel) { ${values} }
    ?entity <http://www.cidoc-crm.org/cidoc-crm/P1_is_identified_by> ?appellation .
    ?appellation <http://www.cidoc-crm.org/cidoc-crm/P2_has_type> <${PRIMARY_APPELLATION_TYPE}> .
    GRAPH ?graph { ?appellation <http://www.cidoc-crm.org/cidoc-crm/P190_has_symbolic_content> ?oldLabel . }
    FILTER(STR(?oldLabel) != ?newLabel)`;
  const context = { context: { repository: 'default' } };
  return SparqlClient.select(`SELECT DISTINCT ?entity ?newLabel WHERE { ${where} }`, context)
    .flatMap((result) => {
      const renamed: RenamedResource[] = result.results.bindings.map((b) => ({
        iri: b['entity'].value,
        label: b['newLabel'].value,
      }));
      if (renamed.length === 0) {
        return Kefir.constant(renamed);
      }
      const update = `DELETE { GRAPH ?graph { ?appellation <http://www.cidoc-crm.org/cidoc-crm/P190_has_symbolic_content> ?oldLabel . } }
        INSERT { GRAPH ?graph { ?appellation <http://www.cidoc-crm.org/cidoc-crm/P190_has_symbolic_content> ?newLabel . } }
        WHERE { ${where} }`;
      return SparqlClient.executeSparqlUpdate(update, context)
        .flatMap(() =>
          Kefir.combine(
            renamed.map((resource) =>
              invalidateCacheForResource(Rdf.iri(resource.iri))
                // without the permission to invalidate caches, the labels are shown once the cache expires
                .flatMapErrors(() => Kefir.constant(''))
            )
          )
        )
        .map(() => renamed);
    })
    .toProperty();
}

const SAMPLED_OBJECT_OF_ACTIVITY = `
  <http://www.cidoc-crm.org/cidoc-crm/P16_used_specific_object>|<http://www.cidoc-crm.org/extensions/crmsci/O35_observed_entity>`;

/**
 * For a new sampling site whose context names the activity but not the object: the object it is
 * found on, recorded in the context (so that later edits keep it). That is the object of the activity
 * shown by the annotated image (or by a region of it) — the instruments an activity used are not —
 * or else the activity's only object. Otherwise the site is saved found on no object.
 */
export function withSampledObject(annotation: OARegionAnnotation): Kefir.Property<OARegionAnnotation> {
  const semantic = annotation.semanticAnnotation;
  const context = semantic && semantic.context;
  const image = annotation.on && annotation.on[0] && annotation.on[0].full;
  if (semanticAnnotationKind(semantic && semantic.mode) !== 'samplingSite' || !context || context.objectIri
      || !context.activityIri || !image) {
    return Kefir.constant(annotation);
  }
  const activity = `<${context.activityIri}>`;
  const shownByImage = `SELECT ?object WHERE {
    <${image}> ^<http://www.cidoc-crm.org/extensions/crmdig/L49_is_primary_area_of>?/(^<http://www.cidoc-crm.org/cidoc-crm/P138i_has_representation>|^<http://www.researchspace.org/ontology/PX_has_main_representation>|<http://www.cidoc-crm.org/cidoc-crm/P138_represents>|<http://www.researchspace.org/ontology/PX_main_represents>) ?object .
    ${activity} ${SAMPLED_OBJECT_OF_ACTIVITY} ?object .
  } LIMIT 1`;
  // two at most: enough to know whether there is only one
  const objectsOfActivity = `SELECT ?object WHERE { ${activity} ${SAMPLED_OBJECT_OF_ACTIVITY} ?object . } LIMIT 2`;
  const objects = (query: string) =>
    SparqlClient.select(query, { context: { repository: 'default' } })
      .map((result) => result.results.bindings.map((b) => b['object'] && b['object'].value).filter(Boolean));

  return objects(shownByImage)
    .flatMap((shown) => (shown.length > 0 ? Kefir.constant(shown) : objects(objectsOfActivity)))
    .map((found) => {
      // the object shown (one at most), or the activity's only one: not one of several
      const objectIri = found.length === 1 ? found[0] : undefined;
      return objectIri
        ? { ...annotation, semanticAnnotation: { ...semantic, context: { ...context, objectIri } } }
        : annotation;
    })
    // without the lookup the site is still saved, found on no object
    .flatMapErrors(() => Kefir.constant(annotation))
    .toProperty();
}

/** The label of a region in a model, as plain text. */
function regionLabel(model: Forms.CompositeValue): string | undefined {
  const state = model.fields.get(ImageRegionLabel.id);
  const value = state && state.values.first();
  const node = value && Forms.FieldValue.asRdfNode(value);
  return node ? annotationPlainText(node.value) : undefined;
}

/** The semantic annotation recorded with a region (ImageRegionSemanticContext), if any. */
export function storedSemanticAnnotation(model: Forms.CompositeValue): SemanticAnnotation | undefined {
  const state = model.fields.get(ImageRegionSemanticContext.id);
  const value = state && state.values.first();
  const node = value && Forms.FieldValue.asRdfNode(value);
  if (!node || !node.isLiteral()) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(node.value);
    if (!parsed || typeof parsed.mode !== 'object' || !parsed.mode || typeof parsed.mode.iri !== 'string') {
      return undefined;
    }
    const context = parsed.context && typeof parsed.context === 'object' ? parsed.context : {};
    const entities = parsed.entities && typeof parsed.entities === 'object' ? parsed.entities : undefined;
    return entities ? { mode: parsed.mode, context, entities } : { mode: parsed.mode, context };
  } catch (e) {
    return undefined;
  }
}

/**
 * The model that replaces a region's container on update. Mirador's annotation has no semantic
 * mode, so the one recorded with the region is used. A region without one (saved before it was
 * recorded) keeps the entities its container holds (ImageRegionPreservedEntities).
 */
export function modelForUpdate(annotation: OARegionAnnotation, initialModel: Forms.CompositeValue): Forms.CompositeValue {
  if (annotation.semanticAnnotation) {
    return convertAnnotationToCompositeValue(annotation);
  }
  const semanticAnnotation = storedSemanticAnnotation(initialModel);
  if (semanticAnnotation) {
    return convertAnnotationToCompositeValue({ ...annotation, semanticAnnotation });
  }
  return convertAnnotationToCompositeValue(annotation, { preserveExistingEntities: true });
}

/**
 * ldp client for AnnotationContainer container
 */
export class LdpRegionServiceClass extends LdpService {
  private readonly persistence = new Forms.LdpPersistence({ type: 'ldp', repository: 'default' });
  // the resources a region represents are saved as their forms save them
  private readonly resourcePersistence = new SparqlPersistence({
    type: 'sparql',
    repository: 'default',
    targetInsertGraphIri: 'http://www.researchspace.org/resource/g/data',
  });

  constructor(container: string) {
    super(container);
  }

  /**
   * Saves a new region, after the resources it represents; then calls onSaved with what it changed.
   */
  public addRegion(region: Region, onSaved?: (change: RegionChange) => void): Kefir.Property<Rdf.Iri> {
    return withSampledObject(region.annotation)
      .map(withSemanticEntities)
      .flatMap<Rdf.Iri>((annotation) => {
        let currentModel: Forms.CompositeValue;
        try {
          currentModel = convertAnnotationToCompositeValue(annotation);
        } catch (error) {
          // reported to Mirador's onError, instead of a region shown but never saved
          return Kefir.constantError<any>(error);
        }
        // the resources the region represents first, then the region that links to them
        return this.saveRepresentedResources(annotation)
          .flatMap(() => this.persistence.persist(Forms.FieldValue.empty, currentModel))
          .map(() => {
            const regionIri = currentModel.subject;
            if (onSaved) {
              onSaved({
                region: regionIri,
                related: regionRelatedResources(regionIri, annotation.semanticAnnotation),
                renamed: [],
              });
            }
            return regionIri;
          });
      })
      .toProperty();
  }

  /**
   * Saves an edited region: only the region and its links (the resources it represents are edited in
   * their forms). When its label changed, renames those resources too. Then calls onSaved with what
   * it changed.
   */
  public updateRegion(
    annotationIri: Rdf.Iri,
    region: Region,
    onSaved?: (change: RegionChange) => void
  ): Kefir.Property<Rdf.Iri> {
    return this.isOldRegion(annotationIri)
      .flatMap((isOldRegion) => {
        if (isOldRegion) {
          const currentModel = convertAnnotationToCompositeValue(region.annotation);
          return this.deleteResource(annotationIri)
            .flatMap(() => this.persistence.persist(Forms.FieldValue.empty, currentModel))
            .map(() => {
              if (onSaved) {
                onSaved({ region: annotationIri, related: [annotationIri.value], renamed: [] });
              }
            });
        }
        return fetchInitialAnnotationModel(annotationIri).flatMap((initialModel) => {
          let currentModel: Forms.CompositeValue;
          try {
            currentModel = modelForUpdate(region.annotation, initialModel);
          } catch (error) {
            // reported to Mirador's onError, instead of a save that never ends
            return Kefir.constantError<any>(error);
          }
          const oldLabel = regionLabel(initialModel);
          const textResource = getAnnotationTextResource(region.annotation);
          const newLabel = annotationPlainText(textResource ? textResource.chars : '');
          const stored = storedSemanticAnnotation(initialModel);
          const relabelled = oldLabel !== undefined && newLabel !== oldLabel;
          const renaming = relabelled
            ? renameSemanticEntities(stored, newLabel)
            : Kefir.constant<RenamedResource[]>([]);
          return this.persistence.persist(initialModel, currentModel)
            .flatMap(() => this.saveRepresentedResources({ ...region.annotation, semanticAnnotation: stored }))
            .flatMap(() => renaming)
            .map((renamed) => {
              if (onSaved) {
                const semantic = storedSemanticAnnotation(currentModel) || stored;
                onSaved({ region: annotationIri, related: regionRelatedResources(annotationIri, semantic), renamed });
              }
            });
        });
      })
      .map(() => {
        return annotationIri;
      })
      .toProperty();
  }

  /**
   * Saves the resources a region represents (types, labels, links to the object, examination or
   * activity), as their forms create them: once, when they do not exist yet. The region records their
   * IRIs when it is created; saving it, created or edited, saves them if they are not in the store.
   */
  private saveRepresentedResources(annotation: OARegionAnnotation): Kefir.Property<void> {
    const semantic = annotation.semanticAnnotation;
    const entities = semantic && semantic.entities;
    const iris = entities ? Object.keys(entities).map((role) => (entities as any)[role]).filter(Boolean) : [];
    if (iris.length === 0) {
      return Kefir.constant<void>(undefined);
    }
    const existing = `SELECT ?entity WHERE {
      VALUES ?entity { ${iris.map((iri) => `<${iri}>`).join(' ')} }
      ?entity a ?type .
    } LIMIT 1`;
    return SparqlClient.select(existing, { context: { repository: 'default' } })
      .flatMap((result) => {
        const model = result.results.bindings.length === 0 ? entityCreationModel(annotation) : undefined;
        return model
          ? this.resourcePersistence.persist(Forms.FieldValue.empty, model)
          : Kefir.constant<void>(undefined);
      })
      .toProperty();
  }

  public search(resourceIri: Rdf.Iri): Kefir.Property<OARegionAnnotation[]> {
    // we assume that regions are always stored in the default repository
    return SparqlClient.select(this.selectForRegions(resourceIri), { context: { repository: 'default' } })
      .flatMap((result) => {
        if (result.results.bindings.length === 0) {
          return Kefir.constant<OARegionAnnotation[]>([]);
        }
        return Kefir.combine<OARegionAnnotation>(
          result.results.bindings.map((row) => this.getRegionFromSparql(<Rdf.Iri>row['region']))
        );
      })
      .map((regions) => regions.filter((region) => Boolean(region['@id'])))
      .toProperty();
  }

  public getRegionFromSparql(
    regionIri: Rdf.Iri,
    constructQuery?: SparqlJs.ConstructQuery
  ): Kefir.Property<OARegionAnnotation> {
    const query = constructQuery || this.constructForRegion(regionIri);
    return SparqlClient.sendSparqlQuery(query, 'application/ld+json', { context: { repository: 'default' } })
      .map((res) => JSON.parse(res))
      .flatMap(this.processRegionJsonResponse)
      .toProperty();
  }

  private processRegionJsonResponse = (res: {}) => {
    const documentLoader = JsonLd.makeDocumentLoader({
      overrideContexts: {
        'http://iiif.io/api/presentation/2/context.json': IIIF_PRESENTATION_CONTEXT,
      },
    });
    return JsonLd.frame(res, ANNOTATION_FRAME, { documentLoader })
      .flatMap((framed) => JsonLd.compact(framed, framed['@context'], { documentLoader }))
      .map<OARegionAnnotation>((compacted) => {
        const context = compacted['@context'];
        if (Array.isArray(context)) {
          // remove redundant context for 'on' property, which was added to frame
          // in order to disable array compaction for this property, see:
          // https://github.com/ProjectMirador/mirador/issues/1138
          compacted['@context'] = context[0];
        }
        return compacted;
      });
  };

  public getRegion(regionIri: Rdf.Iri): Kefir.Property<Region> {
    return this.getResourceRequest(regionIri.value, 'application/ld+json').map((jsonText) => ({
      annotation: JSON.parse(jsonText),
    }));
  }

  private selectForRegions(resourceIri: Rdf.Iri): string {
    return `prefix crmdig: <http://www.cidoc-crm.org/extensions/crmdig/>
  select ?region where {
  ?region crmdig:L49_is_primary_area_of ${resourceIri}.
}`;
  }

  private regionQuery = `
prefix oa: <http://www.w3.org/ns/oa#>
prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>
prefix rs: <http://www.researchspace.org/ontology/>
prefix dcmit: <http://purl.org/dc/dcmitype/>
prefix cnt: <http://www.w3.org/2011/content#>
prefix dc: <http://purl.org/dc/elements/1.1/>
prefix crmdig: <http://www.cidoc-crm.org/extensions/crmdig/>

CONSTRUCT {
?annotation a oa:Annotation ;
    oa:motivatedBy oa:commenting ;
    oa:hasTarget _:specificResource ;
    oa:hasBody ?body.
    ?body  a dcmit:Text;
            dc:format "text/html";
            cnt:chars ?label.

    _:specificResource a oa:SpecificResource ;
            oa:hasSource ?img ;
            oa:hasSelector _:selector ;
            rs:viewport ?viewport ;
            rs:boundingBox ?boundingBox .

    _:selector a oa:Choice ;
               oa:default _:fragmentSelector ;
               oa:item _:svgSelector .

    _:svgSelector a oa:SvgSelector ;
                  rdf:value ?svgValue .

    _:fragmentSelector a oa:FragmentSelector ;
                       rdf:value ?boundingBox .
} WHERE {
  ?annotation a rs:EX_Digital_Image_Region ;
              crm:P190_has_symbolic_content ?label ;
              crmdig:L49_is_primary_area_of ?img ;
              rdf:value ?svgValue .

  OPTIONAL { ?annotation rs:viewport ?viewport }
  OPTIONAL { ?annotation rs:boundingBox ?boundingBox }
  # one body for the region: a blank node would be a new body for each solution, i.e. one copy of the
  # text per shape of a region with several shapes
  BIND(IRI(CONCAT(STR(?annotation), "/body")) AS ?body)
}`;

  private constructForRegion(regionIri: Rdf.Iri): SparqlJs.ConstructQuery {
    return SparqlClient.setBindings(SparqlUtil.parseQuery<SparqlJs.ConstructQuery>(this.regionQuery), {
      annotation: regionIri,
    });
  }

  /**
   * Deletes a region, which leaves the resources it represents; then calls onSaved with what it
   * changed (their links to the region are gone).
   */
  deleteRegion(annotationIri: Rdf.Iri, onSaved?: (change: RegionChange) => void) {
    return this.isOldRegion(annotationIri)
      .flatMap((isOldRegion) => {
        if (isOldRegion) {
          return this.deleteResource(annotationIri).map(() => {
            if (onSaved) {
              onSaved({ region: annotationIri, related: [], renamed: [] });
            }
          });
        }
        return fetchInitialAnnotationModel(annotationIri).flatMap((annotationModel) =>
          this.persistence.persist(annotationModel, Forms.FieldValue.empty).map(() => {
            if (onSaved) {
              // not the region itself: there is nothing left to show
              const related = regionRelatedResources(annotationIri, storedSemanticAnnotation(annotationModel))
                .filter((iri) => iri !== annotationIri.value);
              onSaved({ region: annotationIri, related, renamed: [] });
            }
          })
        );
      })
      .toProperty();
  }

  private isOldRegion(annotationIri: Rdf.Iri): Kefir.Property<boolean> {
    return this.get(annotationIri)
      .flatMap(() => {
        return Kefir.constant(true);
      })
      .flatMapErrors(() => {
        return Kefir.constant(false);
      })
      .toProperty();
  }
}

export function getAnnotationTextResource(annotation: OARegionAnnotation): { chars: string } {
  if (annotation && annotation.resource) {
    const resources: any[] = Array.isArray(annotation.resource) ? annotation.resource : [annotation.resource];
    return _.find(resources, (resource) => resource['@type'] === 'dctypes:Text');
  }
}

export function convertAnnotationToCompositeValue(
  annotation: OARegionAnnotation,
  options: { preserveExistingEntities?: boolean } = {}
): Forms.CompositeValue {
  const initial: Forms.CompositeValue = {
    type: Forms.CompositeValue.type,
    subject: Rdf.iri(annotation['@id']),
    definitions: Immutable.Map<string, Forms.FieldDefinition>(ImageRegionFields.map((field) => [field.id, field])),
    fields: Immutable.Map<string, Forms.FieldState>(),
    errors: Forms.FieldError.noErrors,
  };
  const textResource = getAnnotationTextResource(annotation);
  // the resources created for the region: the region records them, and links to those it represents
  const semantic = annotation.semanticAnnotation;
  const hasEntities = Boolean(semantic && semantic.entities && semanticAnnotationKind(semantic.mode));
  const fieldStates: Array<[string, Forms.FieldState]> = ImageRegionFields.map((field) => {
    let values: Immutable.List<Forms.FieldValue>;
    let fieldState = Forms.FieldState.empty;
    if (field.id === ImageRegionType.id) {
      values = Immutable.List<Forms.FieldValue>(
        [rso.EX_Digital_Image_Region, crmdig.D35_Area].map((value) => {
          return Forms.FieldValue.fromLabeled({ value });
        })
      );
    } else if (field.id === ImageRegionLabel.id) {
      const value = Rdf.literal(textResource.chars);
      values = Immutable.List<Forms.FieldValue>([Forms.FieldValue.fromLabeled({ value })]);
    } else if (field.id === ImageRegionBoundingBox.id) {
      values = Immutable.List<Forms.FieldValue>(
        annotation.on.map((on) => {
          const value = Rdf.literal(on.selector.default.value);
          return Forms.FieldValue.fromLabeled({ value });
        })
      );
    } else if (field.id === ImageRegionValue.id) {
      values = Immutable.List<Forms.FieldValue>(
        annotation.on.map((on) => {
          const value = Rdf.literal(on.selector.item.value);
          return Forms.FieldValue.fromLabeled({ value });
        })
      );
    } else if (field.id === ImageRegionViewport.id) {
      const value = Rdf.literal(annotation[rso.viewport.value]);
      values = Immutable.List<Forms.FieldValue>([Forms.FieldValue.fromLabeled({ value })]);
    } else if (field.id === ImageRegionIsPrimaryAreaOf.id) {
      values = Immutable.List<Forms.FieldValue>(
        annotation.on.map((on) => {
          const value = Rdf.iri(on.full);
          return Forms.FieldValue.fromLabeled({ value });
        })
      );
    } else if (field.id === ImageRegionSemanticContext.id) {
      if (hasEntities) {
        const value = Rdf.literal(JSON.stringify(semantic));
        values = Immutable.List<Forms.FieldValue>([Forms.FieldValue.fromLabeled({ value })]);
      }
    } else if (field.id === ImageRegionPreservedEntities.id) {
      if (options.preserveExistingEntities) {
        values = Immutable.List<Forms.FieldValue>([Forms.FieldValue.fromLabeled({ value: Rdf.literal('true') })]);
      }
    } else if (field.id === ImageRegionRepresents.id) {
      const represented = representedEntities(semantic);
      if (hasEntities && represented.length > 0) {
        values = Immutable.List<Forms.FieldValue>(
          represented.map((iri) => Forms.FieldValue.fromLabeled({ value: Rdf.iri(iri) }))
        );
      }
    }
    if (values) fieldState = Forms.FieldState.set(fieldState, { values });
    return [field.id, fieldState];
  });
  const subject = Forms.generateSubjectByTemplate(SubjectTemplate, undefined, initial);
  const fields = Immutable.Map<string, Forms.FieldState>(fieldStates);
  return Forms.CompositeValue.set(initial, { subject, fields });
}

function fetchInitialAnnotationModel(annotationIri: Rdf.Iri): Kefir.Property<Forms.CompositeValue> {
  const initial: Forms.CompositeValue = {
    type: Forms.CompositeValue.type,
    subject: annotationIri,
    definitions: Immutable.Map<string, Forms.FieldDefinition>(ImageRegionFields.map((field) => [field.id, field])),
    fields: Immutable.Map<string, Forms.FieldState>(),
    errors: Forms.FieldError.noErrors,
  };
  const valuesFetching = ImageRegionFields.map((field) =>
    Forms.queryValues(field.selectPattern, annotationIri).map((bindings) => {
      const values = Immutable.List(bindings.map((b) => Forms.FieldValue.fromLabeled(b)));
      const state = Forms.FieldState.set(Forms.FieldState.empty, { values });
      return [field.id, state] as [string, Forms.FieldState];
    })
  );
  return Kefir.zip(valuesFetching)
    .map((fields) => {
      const nonEmpty = fields.filter(([id, state]) => state.values.size > 0);
      return Forms.CompositeValue.set(initial, { fields: Immutable.Map(nonEmpty) });
    })
    .toProperty();
}

export const LdpRegionService = new LdpRegionServiceClass(rso.ImageRegionContainer.value);
export default LdpRegionService;
