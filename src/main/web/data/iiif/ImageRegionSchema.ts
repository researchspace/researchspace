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

import { vocabularies } from 'platform/api/rdf';
import { rso } from '../vocabularies';

import * as Forms from 'platform/components/forms';

export const SubjectTemplate = `${rso.ImageRegion.value}/{{UUID}}`;

export const ImageRegionType = Forms.normalizeFieldDefinition({
  id: 'type',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT { $subject a $value } WHERE {}`,
  selectPattern: `SELECT ?value WHERE { $subject a ?value }`,
});

export const ImageRegionLabel = Forms.normalizeFieldDefinition({
  id: 'label',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    $subject <http://www.cidoc-crm.org/cidoc-crm/P190_has_symbolic_content> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.cidoc-crm.org/cidoc-crm/P190_has_symbolic_content> ?value .
  }`,
});

export const ImageRegionBoundingBox = Forms.normalizeFieldDefinition({
  id: 'boundingBox',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    $subject <http://www.researchspace.org/ontology/boundingBox> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.researchspace.org/ontology/boundingBox> ?value .
  }`,
});

export const ImageRegionValue = Forms.normalizeFieldDefinition({
  id: 'value',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    $subject <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> ?value .
  }`,
});

export const ImageRegionViewport = Forms.normalizeFieldDefinition({
  id: 'viewport',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    $subject <http://www.researchspace.org/ontology/viewport> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.researchspace.org/ontology/viewport> ?value.
  }`,
});

export const ImageRegionIsPrimaryAreaOf = Forms.normalizeFieldDefinition({
  id: 'isPrimaryAreaOf',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    $subject <http://www.cidoc-crm.org/extensions/crmdig/L49_is_primary_area_of> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.cidoc-crm.org/extensions/crmdig/L49_is_primary_area_of> ?value .
  }`,
});

/*
 * What an image region represents (a physical feature, a visual item, a sampling site with its sample
 * taking, sample and place, a measurement) are resources of their own, as if created with their
 * forms: they get their IRIs from the forms' subject templates (LDPImageRegionService), are created
 * once, with SPARQL into the data graph (the ImageRegionCreate* fields), and are edited in their forms.
 * The region's LDP container holds only the region and its links to them (ImageRegionRepresents):
 * editing the region replaces only those, deleting it leaves them.
 *
 * A creation field gets one value, an IRI made by LDPImageRegionService.semanticFieldValue(): the
 * image IRI followed by "&name=value" parameters and a final "&" (entity IRIs, labels, type, object,
 * activity, ...). The patterns read the parameters back with parameter(). SPARQL has no URL-decoding
 * function, so a parameter value has only the characters an IRI cannot hold percent-encoded, plus '&'
 * (the separator) and '%' itself; everything else, '/' and accented letters included, is passed as it
 * is.
 */
const PARAMETER_ESCAPES: ReadonlyArray<[string, string]> = [
  [' ', '%20'], ['&', '%26'], ['#', '%23'], ['<', '%3C'], ['>', '%3E'], ['"', '%22'],
  ['{', '%7B'], ['}', '%7D'], ['|', '%7C'], ['\\', '%5C'], ['^', '%5E'], ['`', '%60'],
  ['%', '%25'],
];

/** Encodes a parameter value; runs of whitespace (newlines too) become one space. */
export function encodeSemanticParameter(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/[ &#<>"{}|\\^`%]/g, (c) => {
    const escape = PARAMETER_ESCAPES.find(([char]) => char === c);
    return escape ? escape[1] : c;
  });
}

/** SPARQL expression that decodes an encodeSemanticParameter() string held in `expression`. */
function decodeSemanticParameter(expression: string): string {
  // REPLACE's replacement is a SPARQL string literal and then an XPath replacement string:
  // a backslash is written \\\\ and a double quote \".
  const replacement = (c: string) => (c === '\\' ? '\\\\\\\\' : c === '"' ? '\\"' : c);
  return PARAMETER_ESCAPES.reduce(
    (acc, [c, code]) => `REPLACE(${acc}, "${code}", "${replacement(c)}")`,
    expression
  );
}

/**
 * SPARQL expression for the decoded value of a parameter of $value (bound to ?encoded); an error, so
 * an unbound variable in a BIND, when the value has no such parameter. Plain BINDs, no OPTIONAL, so
 * that the patterns do not depend on the evaluation order of the store.
 */
function parameter(name: string): string {
  const value = `REPLACE(?encoded, "^.*&${name}=([^&]*)&.*$", "$1")`;
  return `IF(CONTAINS(?encoded, "&${name}="), ${decodeSemanticParameter(value)}, ?noSuchParameter)`;
}

const RESOURCE_TYPE = 'http://www.researchspace.org/resource/system/vocab/resource_type/';
const PRIMARY_APPELLATION = `<${RESOURCE_TYPE}primary_appellation>`;

/** Triples of the primary appellation of an entity. */
function appellation(entity: string, appellationIri: string, label: string): string {
  return `${entity} crm:P1_is_identified_by ${appellationIri} .
    ${appellationIri} a crm:E41_Appellation .
    ${appellationIri} crm:P2_has_type ${PRIMARY_APPELLATION} .
    ${appellationIri} crm:P190_has_symbolic_content ${label} .`;
}

/**
 * The semantic annotation mode and context the region was created with, and the IRIs of the resources
 * created for it (JSON): editing the region links them again, and renames them when its label changes.
 */
export const ImageRegionSemanticContext = Forms.normalizeFieldDefinition({
  id: 'semanticContext',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    $subject <http://www.researchspace.org/ontology/PX_semantic_annotation_context> $value .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject <http://www.researchspace.org/ontology/PX_semantic_annotation_context> ?value .
  }`,
});

/**
 * For a region saved before its semantic context was recorded (ImageRegionSemanticContext): copies
 * what its container holds besides the region's own fields, i.e. the entities it represents, so that
 * editing the region (its container is replaced as a whole) keeps them. The copy is read from the
 * store before the container is replaced.
 */
export const ImageRegionPreservedEntities = Forms.normalizeFieldDefinition({
  id: 'preservedEntities',
  xsdDatatype: vocabularies.xsd._string,
  insertPattern: `INSERT {
    ?s ?p ?o .
  } WHERE {
    BIND(IRI(CONCAT(STR($subject), "/container/context")) AS ?graph)
    BIND(IRI(CONCAT(STR($subject), "/container")) AS ?container)
    GRAPH ?graph { ?s ?p ?o . }
    # the LDP description of the container is written by the container itself
    FILTER(?s != ?container && ?p != <http://www.w3.org/ns/ldp#contains>)
    # the region's own fields are written from the annotation
    FILTER(?s != $subject || ?p NOT IN (
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#type>,
      crm:P190_has_symbolic_content,
      <http://www.researchspace.org/ontology/boundingBox>,
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#value>,
      <http://www.researchspace.org/ontology/viewport>,
      <http://www.cidoc-crm.org/extensions/crmdig/L49_is_primary_area_of>,
      <http://www.researchspace.org/ontology/PX_semantic_annotation_context>
    ))
  }`,
  // nothing to load: the field only marks the regions to copy
  selectPattern: `SELECT ?value WHERE { VALUES ?value {} }`,
});

/**
 * The resources the region represents (its main representation of them), with the inverse links:
 * the region's own data, so deleting the region removes the links and leaves the resources.
 */
export const ImageRegionRepresents = Forms.normalizeFieldDefinition({
  id: 'represents',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    $subject crm:P138_represents $value .
    $value crm:P138i_has_representation $subject .
    $subject <http://www.researchspace.org/ontology/PX_main_represents> $value .
    $value <http://www.researchspace.org/ontology/PX_has_main_representation> $subject .
  } WHERE {}`,
  selectPattern: `SELECT ?value WHERE {
    $subject crm:P138_represents ?value .
  }`,
});

// The creation fields are used to create resources, not to edit them: they load nothing, and delete
// nothing, as deleting or editing a region leaves the resources it represents (edited in their forms).
// The SPARQL persistence saves a field only with both an insert and a delete pattern.
const NOTHING_TO_LOAD = `SELECT ?value WHERE { VALUES ?value {} }`;
const RESOURCES_ARE_KEPT = `DELETE { $subject <http://www.researchspace.org/ontology/nothing> $value . } WHERE { FILTER(false) }`;

/** E26 Physical Feature mode: a feature (of the object, when given). */
export const ImageRegionCreatePhysicalFeature = Forms.normalizeFieldDefinition({
  id: 'createPhysicalFeature',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    ?feature a crm:E26_Physical_Feature .
    ?feature crm:P2_has_type ?p2Type .
    ?feature crm:P56i_is_found_on ?objectIri .
    ?objectIri crm:P56_bears_feature ?feature .
    ${appellation('?feature', '?featureAppellation', '?featureLabel')}
  } WHERE {
    BIND(STR($value) AS ?encoded)
    BIND(IRI(${parameter('feature')}) AS ?feature)
    BIND(${parameter('featureLabel')} AS ?featureLabel)
    BIND(IRI(${parameter('p2Type')}) AS ?p2Type)
    BIND(IRI(${parameter('objectIri')}) AS ?objectIri)
    BIND(IRI(CONCAT(STR(?feature), "/primary_appellation")) AS ?featureAppellation)
  }`,
  selectPattern: NOTHING_TO_LOAD,
  deletePattern: RESOURCES_ARE_KEPT,
});

/**
 * E36 Visual Item, E37 Mark and E34 Inscription modes: the visual item; when the object is given,
 * the object shows it, on a physical feature of the object (PC130 shows features of).
 */
export const ImageRegionCreateVisualItem = Forms.normalizeFieldDefinition({
  id: 'createVisualItem',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    ?visualItem a ?rdfType .
    ?visualItem crm:P2_has_type ?p2Type .
    ${appellation('?visualItem', '?visualItemAppellation', '?visualItemLabel')}

    ?objectIri crm:P65_shows_visual_item ?visualItem .
    ?visualItem crm:P65i_is_shown_by ?objectIri .

    ?feature a crm:E26_Physical_Feature .
    ?objectIri crm:P56_bears_feature ?feature .
    ?feature crm:P56i_is_found_on ?objectIri .
    ${appellation('?feature', '?featureAppellation', '?featureLabel')}

    ?pc130 a crm:PC130_shows_features_of .
    ?pc130 crm:P01_has_domain ?visualItem .
    ?visualItem crm:P01i_is_domain_of ?pc130 .
    ?pc130 crm:P02_has_range ?feature .
    ?feature crm:P02i_is_range_of ?pc130 .
  } WHERE {
    BIND(STR($value) AS ?encoded)
    BIND(IRI(${parameter('visualItem')}) AS ?visualItem)
    BIND(${parameter('visualItemLabel')} AS ?visualItemLabel)
    BIND(IRI(${parameter('type')}) AS ?rdfType)
    BIND(IRI(${parameter('p2Type')}) AS ?p2Type)
    BIND(IRI(${parameter('objectIri')}) AS ?objectIri)
    BIND(IRI(${parameter('feature')}) AS ?feature)
    BIND(${parameter('featureLabel')} AS ?featureLabel)
    BIND(IRI(CONCAT(STR(?visualItem), "/primary_appellation")) AS ?visualItemAppellation)
    BIND(IRI(CONCAT(STR(?feature), "/primary_appellation")) AS ?featureAppellation)
    BIND(IRI(CONCAT(STR(?feature), "/PC130_shows_features_of")) AS ?pc130)
  }`,
  selectPattern: NOTHING_TO_LOAD,
  deletePattern: RESOURCES_ARE_KEPT,
});

/**
 * Sampling Site mode (E26 typed sampling_site): the site on the sampled object, the sample taking
 * (part of the activity, when given), the sample removed and the place sampled.
 */
export const ImageRegionCreateSamplingSite = Forms.normalizeFieldDefinition({
  id: 'createSamplingSite',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    ?samplingSite a crm:E26_Physical_Feature .
    ?samplingSite crm:P2_has_type <${RESOURCE_TYPE}sampling_site> .
    ?samplingSite crm:P56i_is_found_on ?objectSampled .
    ?objectSampled crm:P56_bears_feature ?samplingSite .
    ${appellation('?samplingSite', '?samplingSiteAppellation', '?samplingSiteLabel')}

    ?sampleTaking a crmsci:S2_Sample_Taking .
    ?sampleTaking crm:P9i_forms_part_of ?activityIri .
    ?activityIri crm:P9_consists_of ?sampleTaking .
    ?samplingSite crmsci:O3i_was_sample_by ?sampleTaking .
    ?sampleTaking crmsci:O3_sampled_from ?samplingSite .
    ${appellation('?sampleTaking', '?sampleTakingAppellation', '?sampleTakingLabel')}

    ?sample a crmsci:S13_Sample .
    ?sample crm:P2_has_type <${RESOURCE_TYPE}heritage_sample> .
    ?sampleTaking crmsci:O5_removed ?sample .
    ?sample crmsci:O5i_was_removed_by ?sampleTaking .
    ${appellation('?sample', '?sampleAppellation', '?sampleLabel')}

    ?samplingPlace a crm:E53_Place .
    ?samplingPlace crm:P2_has_type <${RESOURCE_TYPE}sampling_place> .
    ?samplingSite crm:P156_occupies ?samplingPlace .
    ?samplingPlace crm:P156i_is_occupied_by ?samplingSite .
    ?sampleTaking crmsci:O4_sampled_at ?samplingPlace .
    ?samplingPlace crmsci:O4i_was_sampling_location_of ?sampleTaking .
    ${appellation('?samplingPlace', '?samplingPlaceAppellation', '?samplingPlaceLabel')}
  } WHERE {
    BIND(STR($value) AS ?encoded)
    BIND(IRI(${parameter('activityIri')}) AS ?activityIri)
    BIND(IRI(${parameter('objectIri')}) AS ?objectSampled)
    BIND(IRI(${parameter('samplingSite')}) AS ?samplingSite)
    BIND(IRI(${parameter('sampleTaking')}) AS ?sampleTaking)
    BIND(IRI(${parameter('sample')}) AS ?sample)
    BIND(IRI(${parameter('samplingPlace')}) AS ?samplingPlace)
    BIND(${parameter('samplingSiteLabel')} AS ?samplingSiteLabel)
    BIND(${parameter('sampleTakingLabel')} AS ?sampleTakingLabel)
    BIND(${parameter('sampleLabel')} AS ?sampleLabel)
    BIND(${parameter('samplingPlaceLabel')} AS ?samplingPlaceLabel)
    BIND(IRI(CONCAT(STR(?samplingSite), "/primary_appellation")) AS ?samplingSiteAppellation)
    BIND(IRI(CONCAT(STR(?sampleTaking), "/primary_appellation")) AS ?sampleTakingAppellation)
    BIND(IRI(CONCAT(STR(?sample), "/primary_appellation")) AS ?sampleAppellation)
    BIND(IRI(CONCAT(STR(?samplingPlace), "/primary_appellation")) AS ?samplingPlaceAppellation)
  }`,
  selectPattern: NOTHING_TO_LOAD,
  deletePattern: RESOURCES_ARE_KEPT,
});

/**
 * Measurement modes (D11 Digital Measurement Event, typed by the measurement technique): the
 * measurement, part of the examination (when given), and what it measured (parameter "measured": the
 * object, a sample, or a new feature of the object typed measurement_site).
 */
export const ImageRegionCreateDigitalMeasurement = Forms.normalizeFieldDefinition({
  id: 'createDigitalMeasurement',
  xsdDatatype: vocabularies.xsd.anyURI,
  insertPattern: `INSERT {
    ?measurement a ?rdfType .
    ?measurement crm:P2_has_type ?p2Type .
    ?measurement crm:P9i_forms_part_of ?examinationIri .
    ?examinationIri crm:P9_consists_of ?measurement .
    ?measurement crmsci:O24_measured ?measured .
    ?measured crmsci:O24i_was_measured_by ?measurement .
    ${appellation('?measurement', '?measurementAppellation', '?measurementLabel')}

    ?feature a crm:E26_Physical_Feature .
    ?feature crm:P2_has_type <${RESOURCE_TYPE}measurement_site> .
    ?feature crm:P56i_is_found_on ?objectIri .
    ?objectIri crm:P56_bears_feature ?feature .
    ${appellation('?feature', '?featureAppellation', '?featureLabel')}
  } WHERE {
    BIND(STR($value) AS ?encoded)
    BIND(IRI(${parameter('measurement')}) AS ?measurement)
    BIND(${parameter('measurementLabel')} AS ?measurementLabel)
    BIND(IRI(${parameter('type')}) AS ?rdfType)
    BIND(IRI(${parameter('p2Type')}) AS ?p2Type)
    BIND(IRI(${parameter('examinationIri')}) AS ?examinationIri)
    BIND(IRI(${parameter('objectIri')}) AS ?objectIri)
    BIND(IRI(${parameter('measured')}) AS ?measured)
    BIND(IRI(${parameter('feature')}) AS ?feature)
    BIND(${parameter('featureLabel')} AS ?featureLabel)
    BIND(IRI(CONCAT(STR(?measurement), "/primary_appellation")) AS ?measurementAppellation)
    BIND(IRI(CONCAT(STR(?feature), "/primary_appellation")) AS ?featureAppellation)
  }`,
  selectPattern: NOTHING_TO_LOAD,
  deletePattern: RESOURCES_ARE_KEPT,
});

/** The fields of the region's LDP container. */
export const ImageRegionFields: ReadonlyArray<Forms.FieldDefinition> = [
  ImageRegionType,
  ImageRegionLabel,
  ImageRegionBoundingBox,
  ImageRegionValue,
  ImageRegionViewport,
  ImageRegionIsPrimaryAreaOf,
  ImageRegionSemanticContext,
  ImageRegionPreservedEntities,
  ImageRegionRepresents,
];

/** The fields that create what a region represents, once, with SPARQL into the data graph. */
export const ImageRegionEntityFields: ReadonlyArray<Forms.FieldDefinition> = [
  ImageRegionCreatePhysicalFeature,
  ImageRegionCreateVisualItem,
  ImageRegionCreateSamplingSite,
  ImageRegionCreateDigitalMeasurement,
];
