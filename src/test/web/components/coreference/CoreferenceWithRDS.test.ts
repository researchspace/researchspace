/**
 * Copyright (c) 2026 ResearchSpace contributors.
 * 
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from 'chai';
import * as SparqlJs from 'sparqljs';
import * as Handlebars from 'handlebars';
import { Parser as HtmlParser, Node } from 'html-to-react';
import { GenericFunctions } from 'platform/api/services/template/functions/GenericFunctions';
import { StringsFunctions } from 'platform/api/services/template/functions/StringsFunctions';
import { extractTemplateScope } from 'platform/api/module-loader/Registry';

const source: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FCoreferenceWithRDS.html').default;
const modal: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FCoreferenceWithReferenceDataModal.html').default;
const simpleCollectionBrowser: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FSimpleCollectionBrowser.html').default;
const metadataTab: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FFormMetadataTab.html').default;
const formCoreferences: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2FFormCoreferences.html').default;
const typeForm: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/data/templates/http%3A%2F%2Fwww.researchspace.org%2Fresource%2Fsystem%2Fforms%2FType.html').default;
const coreferenceKp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fentity%2Fcoreference.trig').default;
const approximatesKp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fplace%2Fapproximates_place.trig').default;
const pc130Kp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fthing%2FPC130_shows_features_of.trig').default;
const exactMatchKp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fterm%2Fexact_match.trig').default;
const identifierKp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fentity%2Fidentifier.trig').default;
const timeSpanKp: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/system/http%3A%2F%2Fwww.researchspace.org%2Fpattern%2Fsystem%2Fcoreference%2Ftime-span.trig').default;
const resourceTypes: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/authorities/http%3A%2F%2Fwww.researchspace.org%2Fresource%2Fsystem%2Fvocab%2Fresource_type.trig').default;
const referenceData: string = require('!!raw-loader!../../../../main/resources/org/researchspace/apps/default/ldp/authorities/http%3A%2F%2Fwww.researchspace.org%2Fresource%2Freference_data.trig').default;

const recordIri = 'https://example.org/place/berlin';

function findNode(node: Node, matches: (node: Node) => boolean): Node | undefined {
  if (matches(node)) { return node; }
  for (const child of node.children || []) {
    const found = findNode(child, matches);
    if (found) { return found; }
  }
  return undefined;
}

/** Parses the template, with the server-side layer rendered, into nodes. */
async function parseTemplate(): Promise<Node> {
  const markup = expandServerPartials(source.replace(/\[\[!--[\s\S]*?--\]\]/g, ''));
  // the processing instruction returns the parsed nodes instead of React elements,
  // like TemplateParser.escapeRemoteTemplateHtml
  return (await new HtmlParser(null).parseWithInstructions(`<div>${markup}</div>`, () => true, [{
    shouldProcessNode: () => true,
    processNode: (node: Node) => node as any,
  }])) as any as Node;
}

/**
 * Renders a partial of a component of the template the way the platform does:
 * the markup is parsed into nodes, the <template> elements of the component are
 * registered in its template scope, and the partial is rendered with the given
 * data. Server-side comments are removed like on the server. Reading attributes
 * from the DOM decodes HTML entities, like Registry does with he.decode.
 */
async function renderPartial(component: (node: Node) => boolean, partial: string, data: object) {
  const node = findNode(await parseTemplate(), component);
  expect(node, `component with the ${partial} partial`).not.to.equal(undefined);
  const template = await extractTemplateScope(node).compile(`{{> ${partial}}}`);
  const element = document.createElement('div');
  element.innerHTML = template(data);
  return element;
}

/**
 * Renders the server-side layer of the template ([[ ]]: inline partials, with or without
 * parameters, and their conditions) like the server does before the page reaches the client,
 * leaving the client-side {{ }} as they are.
 */
function expandServerPartials(markup: string) {
  const open = '\u0001', close = '\u0002';
  const server = markup.replace(/\{\{/g, open).replace(/\}\}/g, close)
    .replace(/\[\[/g, '{{').replace(/\]\]/g, '}}');
  return Handlebars.create().compile(server, {noEscape: true})({})
    .replace(new RegExp(open, 'g'), '{{').replace(new RegExp(close, 'g'), '}}');
}

/** The prefixes the platform adds to the patterns of the templates and KPs. */
const sparqlPrefixes = ['crm: <http://www.cidoc-crm.org/cidoc-crm/>', 'skos: <http://www.w3.org/2004/02/skos/core#>',
  'rdfs: <http://www.w3.org/2000/01/rdf-schema#>', 'Platform: <http://www.researchspace.org/resource/system/>']
  .map(prefix => `PREFIX ${prefix}\n`).join('');

/** Escapes a string for use in a regular expression. */
function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Reads a JSON attribute like Registry: entities decoded, line breaks removed, then parsed. */
function jsonAttribute(element: Element, name: string) {
  return JSON.parse(element.getAttribute(name).replace(/(\r\n|\n|\r|\t)/gm, ''));
}

const isResultTable = (node: Node) => node.name === 'semantic-table'
  && /-coreference-result-query$/.test(node.attribs.id || '');

/**
 * Renders the groups of the result table with the given query results, like the table does:
 * each row through the tuple template, with the row's variables (and its index) merged over
 * the dialog's.
 */
async function render(bindings: Array<{[variable: string]: {value: string}}>, options: object = {}) {
  const list = document.createElement('div');
  list.className = 'rds-groups';
  for (let index = 0; index < bindings.length; index++) {
    const row = await renderPartial(isResultTable, 'group', {
      viewId: 'rds', recordIri, ...options, ...bindings[index], __semanticTableIndex: {value: String(index)},
    });
    list.append(...Array.from(row.childNodes));
  }
  return list;
}

const crm = 'http://www.cidoc-crm.org/cidoc-crm/';

/**
 * Renders the group button ("Add all in group" / "Remove all in group") with the given
 * results of its query (the linked entries of the group).
 */
function renderGroupAction(members: string[], linked: Array<{[variable: string]: {value: string}}>, options: object = {}) {
  return renderPartial(node => node.name === 'semantic-query' && node.attribs.template === '{{> groupAction}}',
    linked.length ? 'groupAction' : 'addAll', {
      bindings: linked, viewId: 'rds', recordIri, groupIndex: 0,
      entryCount: String(members.length), groupMembers: GenericFunctions.sort(members), ...options,
    });
}

/** Packs an entry like the result query: position|~|IRI|~|dataset|~|record id|~|is reference|~|name|~|description */
function entry(position: number, iri: string, dataset: string, isReference: boolean, name: string, description = '') {
  return [('0000' + position).slice(-4), iri, dataset, '', isReference ? '1' : '0', name, description].join('|~|');
}

function group(members: string[], match = 'true', entries = String(members.length)) {
  return {
    reference: {value: 'http://www.wikidata.org/entity/Q64'},
    groupScore: {value: '134.69397'},
    groupOrdinal: {value: '0'},
    groupMatch: {value: match},
    groupType: {value: 'Place'},
    entries: {value: entries},
    members: {value: members.join('|#|')},
  };
}

const wikidata = entry(0, 'http://www.wikidata.org/entity/Q64', 'wikidata', true, 'Berlin');
const geonames = entry(2, 'https://sws.geonames.org/2950159/', 'geonames', false, 'Land Berlin');
// quotes, an apostrophe, an ampersand, braces and a line break must all survive the JSON of the event data
const gndDescription = 'Hauptstadt und Bundesland; "Doppelstadt" & it\'s {1307}\nUnion, 1370 gemeinsamer Rat';
const gnd = entry(10, 'https://d-nb.info/gnd/4005728-8', 'gnd', false, 'Berlin (GND)', gndDescription);

describe('sort template helper', () => {
  it('returns a sorted copy and leaves the input unchanged', () => {
    const input = ['0010|b', '0002|a', '0000|c'];
    expect(GenericFunctions.sort(input)).to.deep.equal(['0000|c', '0002|a', '0010|b']);
    expect(input).to.deep.equal(['0010|b', '0002|a', '0000|c']);
  });

  it('returns an empty array for anything but an array', () => {
    expect(GenericFunctions.sort(undefined)).to.deep.equal([]);
    expect(GenericFunctions.sort('0002|a')).to.deep.equal([]);
  });
});

describe('concat template helper', () => {
  it('joins its arguments and leaves out undefined and null', () => {
    const options = {};
    expect(StringsFunctions.concat('a', '|~|', 'b', options)).to.equal('a|~|b');
    expect(StringsFunctions.concat('a', '|~|', undefined, options)).to.equal('a|~|');
    expect(StringsFunctions.concat(null, 1, options)).to.equal('1');
  });
});

describe('Coreference with RDS result groups', () => {
  it('lists the entries of a group in the order of the RDS response', async () => {
    const element = await render([group([gnd, wikidata, geonames])]);
    const links = Array.from(element.querySelectorAll('.rds-group__name a'));
    expect(links.map(link => link.textContent)).to.deep.equal(['Berlin', 'Land Berlin', 'Berlin (GND)']);
    expect(links.map(link => link.getAttribute('href'))).to.deep.equal([
      'http://www.wikidata.org/entity/Q64', 'https://sws.geonames.org/2950159/', 'https://d-nb.info/gnd/4005728-8',
    ]);
    const names = Array.from(element.querySelectorAll('.rds-group__name'));
    expect(names.map(name => Boolean(name.querySelector('.rds-group__reference')))).to.deep.equal([true, false, false]);
    expect(Array.from(element.querySelectorAll('.rds-group__dataset-name')).map(cell => cell.textContent))
      .to.deep.equal(['wikidata', 'geonames', 'gnd']);
  });

  it('pages the groups, 5 per page, each rendered by the group template', async () => {
    const table = findNode(await parseTemplate(), isResultTable);
    expect(table.attribs['tuple-template']).to.equal('{{> group}}');
    expect(table.attribs['number-of-displayed-rows']).to.equal('5');
    expect(table.attribs['class-name']).to.equal('rds-groups');
    expect(JSON.parse(table.attribs.options)).to.deep.equal({showFilter: false, showTableHeading: false, enableSort: false});
  });

  it('renders each group as a collapsible card, open by default', async () => {
    const element = await render([group([wikidata, geonames]), group([gnd], 'false')]);
    const cards = Array.from(element.querySelectorAll('.rds-groups > .rds-group'));
    expect(cards).to.have.length(2);
    expect(cards[0].classList.contains('rds-group--match')).to.equal(true);
    expect(cards[1].classList.contains('rds-group--candidate')).to.equal(true);
    cards.forEach(card => {
      const collapsible = card.querySelector('mp-collapsible-div');
      expect(collapsible.getAttribute('expanded')).to.equal('true');
      expect(collapsible.querySelector('mp-collapsible-div-trigger .rds-group__header')).not.to.equal(null);
      expect(collapsible.querySelector('mp-collapsible-div-content .rds-group__entries')).not.to.equal(null);
    });
    expect(cards[0].querySelector('.rds-group__header').textContent)
      .to.contain('2 equivalent entries').and.to.contain('score 134.7').and.to.contain('confident match');
    expect(cards[1].querySelector('.rds-group__header').textContent)
      .to.contain('1 equivalent entry').and.to.contain('candidate');
  });

  it('adds all the entries of a group, in order, from outside the trigger', async () => {
    const groups = await render([group([gnd, wikidata, geonames])]);
    expect(groups.querySelector('.rds-group > .rds-group__add-all semantic-query'),
      'the group button must not be inside the trigger').not.to.equal(null);
    const element = await renderGroupAction([gnd, wikidata, geonames], []);
    const addAll = element.querySelector('mp-event-trigger');
    expect(addAll.textContent).to.contain('Add all in group');
    expect(jsonAttribute(addAll, 'data').references).to.deep.equal([
      {iri: 'http://www.wikidata.org/entity/Q64', name: 'Berlin', description: ''},
      {iri: 'https://sws.geonames.org/2950159/', name: 'Land Berlin', description: ''},
      {iri: 'https://d-nb.info/gnd/4005728-8', name: 'Berlin (GND)', description: gndDescription},
    ]);
  });

  it('adds one entry with its description', async () => {
    const element = await renderPartial(node => node.name === 'semantic-query' && node.attribs.template === '{{> status}}',
      'status', {
        bindings: [{entry: {value: 'https://d-nb.info/gnd/4005728-8'}}],
        entry: gnd.split('|~|'), viewId: 'rds', recordIri,
      });
    const add = element.querySelector('mp-event-trigger');
    expect(add.getAttribute('id')).to.equal('rds-add-coreference-trigger');
    expect(jsonAttribute(add, 'data').references).to.deep.equal([
      {iri: 'https://d-nb.info/gnd/4005728-8', name: 'Berlin (GND)', description: gndDescription},
    ]);
  });

  it('passes a record label with a backslash, quotes and a line break on intact', async () => {
    const recordLabel = 'Foo\\Bar "Baz"\nsecond line';
    const element = await renderPartial(node => node.name === 'semantic-query' && node.attribs.template === '{{> status}}',
      'status', {
        bindings: [{entry: {value: 'https://d-nb.info/gnd/4005728-8'}}],
        entry: gnd.split('|~|'), viewId: 'rds', recordIri, recordLabel,
      });
    expect(jsonAttribute(element.querySelector('mp-event-trigger'), 'data').recordLabel).to.equal(recordLabel);
    const addAll = (await renderGroupAction([gnd, wikidata], [], {recordLabel})).querySelector('mp-event-trigger');
    expect(jsonAttribute(addAll, 'data').recordLabel).to.equal(recordLabel);
  });

  it('offers no "Add all in group" for a single entry', async () => {
    const element = await render([group([gnd], 'false')]);
    expect(element.querySelector('.rds-group__add-all')).to.equal(null);
  });

  it('counts the coreferenced entries of a group in its header', async () => {
    const element = await render([group([gnd, wikidata])]);
    const refresh = element.querySelector('.rds-group__header mp-event-target-refresh');
    expect(refresh.getAttribute('id')).to.equal('rds-coreference-status');
    const query = refresh.querySelector('semantic-query').getAttribute('query');
    expect(query).to.contain('"http://www.wikidata.org/entity/Q64"');
    expect(query).to.contain('"https://d-nb.info/gnd/4005728-8"');
    expect(query).to.contain(`<${recordIri}> crm:P1_is_identified_by ?identifier`);
  });

  it('refreshes the coreference states without re-running the RDS search', async () => {
    const element = await render([group([wikidata, geonames])]);
    const rowStates = Array.from(element.querySelectorAll('.rds-group__actions > mp-event-target-refresh'));
    expect(rowStates).to.have.length(2);
    rowStates.forEach(state => expect(state.getAttribute('id')).to.equal('rds-coreference-status'));
    expect(source).not.to.contain('-coreference-results');
    const proxies = source.match(/proxy-event-type='Component.Refresh'\s*proxy-targets='([^']*)'/g);
    expect(proxies).to.have.length(2);
    proxies.forEach(proxy => expect(proxy).to.contain(`proxy-targets='["{{viewId}}-coreference-status"]'`));
    // ...and reload the form of the record on the page the dialog was opened from, which the form
    // ignores while it has unsaved changes (no remount of the form any more)
    const reloads = source.match(/proxy-event-type='Form.Reload'\s*proxy-targets='([^']*)'/g);
    expect(reloads).to.have.length(2);
    reloads.forEach(reload => expect(reload).to.contain(`proxy-targets='["{{recordIri}}-resource-form"]'`));
    expect(source).not.to.contain('record-form-refresh');
    expect(simpleCollectionBrowser).not.to.contain('record-form-refresh');
  });

  it('confirms inline, in a panel of the row or of the group that asked for it', async () => {
    const element = await render([group([wikidata, geonames])]);
    const card = element.querySelector('.rds-group');
    const groupPanel = card.querySelector('.rds-group__entries > .rds-group__panel--group > mp-event-target-template-render');
    expect(groupPanel.getAttribute('id')).to.equal('rds-coreference-confirm-0');
    const rowPanels = Array.from(card.querySelectorAll('.rds-group__row > .rds-group__panel--row > mp-event-target-template-render'));
    expect(rowPanels.map(panel => panel.getAttribute('id'))).to.deep.equal(['rds-coreference-confirm-0-0', 'rds-coreference-confirm-0-1']);
    // there is no panel at the top of the dialog any more
    expect(source).not.to.match(/id='\{\{viewId\}\}-coreference-confirm'/);
  });

  it('sends every action to its own panel, with the panel id', () => {
    const triggers = source.match(/<mp-event-trigger id='[^']*'\s*type='Component.TemplateUpdate'\s*targets='[^']*'\s*data='\{ "(references|removals)"[\s\S]*?'>/g);
    expect(triggers).to.have.length(5);
    triggers.forEach(trigger => {
      const target = /targets='\["([^"]*)"\]'/.exec(trigger)[1];
      expect(target).to.match(/^\{\{viewId\}\}-coreference-confirm-\{\{groupIndex\}\}/);
      expect(trigger).to.contain(`"panelId": "${target}"`);
    });
  });

  it('keeps the forms and messages of a panel to that panel', () => {
    const panel = /\[\[#\*inline "confirmPanel"\]\]([\s\S]*?)\[\[\/inline\]\]/.exec(source)[1];
    expect(panel).to.contain("id='{{panelId}}-form'").and.to.contain("id='{{panelId}}-remove-form'");
    expect(panel).not.to.contain('{{viewId}}-coreference-form');
    const proxies = panel.match(/<mp-event-proxy[\s\S]*?<\/mp-event-proxy>/g);
    expect(proxies).to.have.length(6);
    proxies.forEach(proxy => expect(proxy).to.match(/on-event-source='\{\{panelId\}\}-(remove-)?form'/));
    // the background refresh and reload are subscribed before the message replaces the panel
    expect(proxies.map(proxy => /proxy-event-type='([^']*)'/.exec(proxy)[1])).to.deep.equal(
      ['Component.Refresh', 'Form.Reload', 'Component.TemplateUpdate', 'Component.Refresh', 'Form.Reload', 'Component.TemplateUpdate']);
    proxies.filter(proxy => /TemplateUpdate/.test(proxy))
      .forEach(proxy => expect(proxy).to.contain(`proxy-targets='["{{panelId}}"]'`).and.to.contain('"panelId": "{{panelId}}"'));
    expect(panel.match(/-dismiss-trigger/g)).to.have.length(2);
    // closed with an icon button, labelled for screen readers
    expect(panel.match(/class="rds-group__panel-close"[^>]*aria-label="Close this message"/g)).to.have.length(2);
    expect(panel).not.to.contain('>Close</button>');
  });
});

describe('Coreference with RDS search form', () => {
  it('runs the search again when the type or the dataset changes', async () => {
    const form = findNode(await parseTemplate(), node => node.name === 'semantic-search-form-query');
    expect(JSON.parse(form.attribs['search-on-change'])).to.deep.equal(['typeInput', 'datasetInput']);
  });
});

describe('Coreference with RDS confirmation', () => {
  function renderConfirm(references: Array<{iri: string, name?: string, description?: string}>, options: object = {}) {
    return renderPartial(node => node.name === 'mp-event-target-template-render'
      && /-coreference-confirm-\{\{groupIndex\}\}$/.test(node.attribs.id || ''), 'confirm', {references, recordIri, viewId: 'rds', ...options});
  }

  function field(element: Element, id: string) {
    return jsonAttribute(element.querySelector('semantic-form'), 'fields').find((f: any) => f.id === id);
  }

  it('passes the descriptions on, shown only for reference places', async () => {
    const references = [
      {iri: 'https://d-nb.info/gnd/4005728-8', description: gndDescription},
      {iri: 'https://sws.geonames.org/2950159/', description: ''},
    ];
    const identifiers = await renderConfirm(references);
    expect(identifiers.querySelectorAll('.rds-confirm__description')).to.have.length(0);
    const element = await renderConfirm(references, {linkProperty: `${crm}P189_approximates`});
    const values = (field: string) => jsonAttribute(
      element.querySelector(`semantic-form-hidden-input[for='${field}']`), 'default-values');
    expect(values('coreference')).to.deep.equal(['https://d-nb.info/gnd/4005728-8', 'https://sws.geonames.org/2950159/']);
    expect(values('coreferenceDescription')).to.deep.equal([
      'https://d-nb.info/gnd/4005728-8|~|' + gndDescription,
      'https://sws.geonames.org/2950159/|~|',
    ]);
    const shown = Array.from(element.querySelectorAll('.rds-confirm__description')).map(node => node.textContent);
    expect(shown).to.deep.equal([gndDescription]);
  });

  it('describes only a reference place, like the entity/description knowledge pattern', async () => {
    const element = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8', description: gndDescription}]);
    const fields = jsonAttribute(element.querySelector('semantic-form'), 'fields');
    const description = fields.find((field: any) => field.id === 'coreferenceDescription');
    // not merged into the record, its identifier or the assignment: only P189 reference places
    expect(description.insertPattern).to.contain(`FILTER(<${crm}P1_is_identified_by> IN (crm:P189_approximates, `);
    expect(description.insertPattern).to.contain('?place crm:P67i_is_referred_to_by ?description');
    expect(description.insertPattern).to.contain('?description a crm:E73_Information_Object');
    expect(description.insertPattern)
      .to.contain('?description crm:P2_has_type <http://www.researchspace.org/resource/vocab/text_type/description>');
    expect(description.insertPattern).to.contain('?descriptionAppellation crm:P190_has_symbolic_content ?text');
  });

  it('links with crm:P1_is_identified_by through an identifier when no link property is given', async () => {
    const element = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8'}]);
    const insert = field(element, 'coreference').insertPattern;
    expect(insert).to.contain(`BIND(<${crm}P1_is_identified_by> AS ?property)`);
    expect(insert).to.contain('?identifier a crm:E42_Identifier');
    expect(element.textContent).to.contain('identifiers of the record');
  });

  it('leaves an entry alone that is already coreferenced, in every insert, by the test of the row status', async () => {
    const element = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8'}], {linkProperty: 'http://www.w3.org/2004/02/skos/core#closeMatch'});
    // the same link properties as the status of a row, so that a skipped entry shows as coreferenced
    // and a link by any other property (e.g. skos:broader) does not block the add
    const linkProperties = 'VALUES ?coreferenceProperty { crm:P189_approximates crm:P130_shows_features_of '
      + ['exactMatch', 'closeMatch', 'broadMatch', 'narrowMatch', 'relatedMatch']
        .map(match => `<http://www.w3.org/2004/02/skos/core#${match}>`).join(' ') + ' }';
    // the label and description inserts run after the link insert: they leave out the chosen property
    const chosen = (filter: string) => `(\\s*${escape(filter)})?`;
    const notCoreferenced = (entry: string) => new RegExp(
      `FILTER NOT EXISTS \\{\\s*${escape(linkProperties)}\\s*\\$subject \\?coreferenceProperty ${escape(entry)} \\.`
      + chosen('FILTER(?coreferenceProperty != <http://www.w3.org/2004/02/skos/core#closeMatch>)') + '\\s*\\}'
      + '\\s*FILTER NOT EXISTS \\{\\s*\\$subject crm:P1_is_identified_by \\?existingIdentifier \\.\\s*'
      + '\\?existingIdentifier a crm:E42_Identifier ;\\s*crm:P190_has_symbolic_content \\?content \\.'
      + chosen('FILTER(<http://www.w3.org/2004/02/skos/core#closeMatch> != crm:P1_is_identified_by)') + '\\s*\\}');
    // e.g. an exact match when "Add all in group" adds close matches: it would share the assignment
    expect(field(element, 'coreference').insertPattern).to.match(notCoreferenced('$value'));
    // the form runs the inserts independently: the reference concept is not added for a skipped entry either
    expect(field(element, 'coreferenceLabel').insertPattern).to.match(notCoreferenced('?place'));
    expect(field(element, 'coreferenceDescription').insertPattern).to.match(notCoreferenced('?place'));
    expect(field(element, 'coreference').insertPattern, 'the link insert tests every way')
      .not.to.contain('FILTER(?coreferenceProperty != ');
    ['coreferenceLabel', 'coreferenceDescription'].forEach(id => expect(field(element, id).insertPattern, id)
      .to.contain('FILTER(?coreferenceProperty != <http://www.w3.org/2004/02/skos/core#closeMatch>)')
      .and.to.contain('FILTER(<http://www.w3.org/2004/02/skos/core#closeMatch> != crm:P130_shows_features_of)'));
    // the status of a row lists the same link properties
    expect(source).to.contain(linkProperties.replace('?coreferenceProperty', '?linkProperty'));
  });

  it('links things as the PC130 construct the record forms show, with a reference thing of the class of the record', async () => {
    const element = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8', name: 'Berlin (GND)'}],
      {linkProperty: `${crm}P130_shows_features_of`, recordClass: `${crm}E22_Human-Made_Object`});
    const insert = field(element, 'coreference').insertPattern;
    // no direct crm:P130_shows_features_of triple: the node <link> with the record as domain, the entry as range
    expect(insert).to.contain('$subject ?directProperty ?target .');
    expect(insert).to.contain('BIND(IF(?property = crm:P130_shows_features_of, ?noDirectLink, ?property) AS ?directProperty)');
    expect(insert).to.contain('BIND(IF(?property = crm:P130_shows_features_of, ?link, ?noFeaturesLink) AS ?featuresLink)');
    ['?featuresLink a crm:PC130_shows_features_of .', '$subject crm:P01i_is_domain_of ?featuresLink .',
      '?featuresLink crm:P01_has_domain $subject .', '?featuresLink crm:P02_has_range $value .',
      '$value crm:P02i_is_range_of ?featuresLink .'].forEach(triple => expect(insert).to.contain(triple));
    // the entry is added as a thing of the class of the record, with our appellation, like a reference place
    const label = field(element, 'coreferenceLabel').insertPattern;
    expect(label).to.contain('FILTER(?property IN (crm:P189_approximates, crm:P130_shows_features_of, ');
    expect(label).to.contain(`IF(?property = crm:P130_shows_features_of, <${crm}E22_Human-Made_Object>, `);
    expect(label).to.contain('BIND(IF(?property IN (crm:P189_approximates, crm:P130_shows_features_of), IRI(CONCAT(');
    expect(field(element, 'coreferenceDescription').insertPattern)
      .to.contain('IN (crm:P189_approximates, crm:P130_shows_features_of, ');
    // without the class of the record: a generic thing
    const generic = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8'}], {linkProperty: `${crm}P130_shows_features_of`});
    expect(field(generic, 'coreferenceLabel').insertPattern).to.contain('IF(?property = crm:P130_shows_features_of, crm:E70_Thing, ');
  });

  it('passes the class of the record on to the confirmation', async () => {
    const element = await renderGroupAction([gnd, wikidata], [], {linkProperty: `${crm}P130_shows_features_of`, recordClass: `${crm}E22_Human-Made_Object`});
    expect(jsonAttribute(element.querySelector('mp-event-trigger'), 'data').recordClass).to.equal(`${crm}E22_Human-Made_Object`);
    expect(modal).to.contain('{{#if resourceOntologyClass}}"recordClass": "{{resourceOntologyClass}}",{{/if}}');
  });

  it('uses the procedure of the resource_type vocabulary without writing it', async () => {
    const insert = field(await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8'}]), 'coreference').insertPattern;
    expect(insert).to.contain('?assignment crm:P33_used_specific_technique ?procedure .');
    expect(insert).not.to.contain('?procedure a crm:E29_Design_or_Procedure');
    expect(insert).not.to.contain('?procedureAppellation');
    expect(resourceTypes).to.match(/<http:\/\/www\.researchspace\.org\/resource\/system\/vocab\/resource_type\/inline_rds_search>\s*a crm:E29_Design_or_Procedure;/);
    expect(referenceData).to.match(/<http:\/\/www\.researchspace\.org\/resource\/reference_data> a crm:E32_Authority_Document;/);
  });

  it('renders valid SPARQL for every kind of link', async () => {
    const references = [{iri: 'https://d-nb.info/gnd/4005728-8', name: 'Berlin "(GND)"', description: gndDescription}];
    const kinds: Array<[string, object]> = [
      ['identifier', {}],
      ['place', {linkProperty: `${crm}P189_approximates`}],
      ['thing', {linkProperty: `${crm}P130_shows_features_of`, recordClass: `${crm}E22_Human-Made_Object`}],
      ['concept', {linkProperty: 'http://www.w3.org/2004/02/skos/core#mappingRelation',
        matchProperty: 'http://www.w3.org/2004/02/skos/core#closeMatch', matchName: 'closeMatch', matchLabel: 'close match'}],
    ];
    for (const [kind, options] of kinds) {
      const element = await renderConfirm(references, options);
      for (const id of ['coreference', 'coreferenceLabel', 'coreferenceDescription']) {
        const pattern = field(element, id).insertPattern.replace(/\$(subject|value)/g, '?$1');
        expect(() => new SparqlJs.Parser().parse(sparqlPrefixes + pattern), `${kind}: ${id}`).not.to.throw();
      }
    }
  });

  it('skips an entry whose assignment is still there after its link was removed in the record form', async () => {
    const element = await renderConfirm([{iri: 'https://d-nb.info/gnd/4005728-8'}], {linkProperty: `${crm}P189_approximates`});
    const insert = field(element, 'coreference').insertPattern;
    expect(insert).to.match(/FILTER NOT EXISTS \{\s*\$subject crm:P140i_was_attributed_by \?existingAssignment \./);
    // not in the label and description inserts, which run after the link insert has made the assignment
    ['coreferenceLabel', 'coreferenceDescription'].forEach(id =>
      expect(field(element, id).insertPattern, id).not.to.contain('?existingAssignment'));
    // the status of a row and of a group counts such an entry as coreferenced
    expect((source.match(/crm:P140i_was_attributed_by \?coreferenceAssignment/g) || []).length).to.equal(8);
  });

  it('documents the link with a verified attribute assignment of the link property', async () => {
    const element = await renderConfirm([{iri: 'https://sws.geonames.org/2950159/'}], {linkProperty: `${crm}P189_approximates`});
    const insert = field(element, 'coreference').insertPattern;
    expect(insert).to.contain(`BIND(<${crm}P189_approximates> AS ?property)`);
    expect(insert).to.contain('$subject ?property ?target');
    expect(insert).to.contain('?assignment a crm:E13_Attribute_Assignment');
    expect(insert).to.contain('?assignment crm:P141_assigned ?target');
    expect(insert).to.contain('?assignment crm:P177_assigned_property_of_type ?property');
    expect(insert).to.contain('?assignment crm:P2_has_type <http://www.researchspace.org/resource/vocab/status/verified>');
    expect(insert).not.to.contain('E15_Identifier_Assignment');
    expect(element.textContent).to.contain('places this place approximates');
  });

  it('passes the RDS names on for the label of an approximated place', async () => {
    const element = await renderConfirm([{iri: 'https://sws.geonames.org/2950159/', name: 'Land "Berlin"'}],
      {linkProperty: `${crm}P189_approximates`});
    expect(jsonAttribute(element.querySelector(`semantic-form-hidden-input[for='coreferenceLabel']`), 'default-values'))
      .to.deep.equal(['https://sws.geonames.org/2950159/|~|Land "Berlin"']);
    const label = field(element, 'coreferenceLabel').insertPattern;
    expect(label).to.contain(`BIND(<${crm}P189_approximates> AS ?property)`);
    expect(label).to.contain('FILTER(?property IN (crm:P189_approximates, ');
    expect(label).to.contain('?place a ?placeClass');
    expect(label).to.contain(
      'BIND(IF(?property = crm:P189_approximates, crm:E53_Place, IF(?property = crm:P130_shows_features_of, crm:E70_Thing, <http://www.w3.org/2004/02/skos/core#Concept>)) AS ?placeClass)');
    expect(label).to.contain('?placeAppellation crm:P2_has_type <http://www.researchspace.org/resource/system/vocab/resource_type/primary_appellation>');
  });
});

describe('Coreference with RDS link property and removal', () => {
  it('passes the link property on to the confirmation', async () => {
    const element = await renderGroupAction([gnd, wikidata], [], {linkProperty: `${crm}P130_shows_features_of`});
    const addAll = element.querySelector('mp-event-trigger');
    expect(jsonAttribute(addAll, 'data').linkProperty).to.equal(`${crm}P130_shows_features_of`);
  });

  it('leaves the link property out of the events when it is not set', async () => {
    const element = await renderGroupAction([gnd, wikidata], []);
    const addAll = element.querySelector('mp-event-trigger');
    expect(jsonAttribute(addAll, 'data')).not.to.have.property('linkProperty');
  });

  it('counts direct P189 / P130 links and PC130 nodes as coreferenced as well as identifiers', async () => {
    const element = await render([group([gnd, wikidata])]);
    const query = element.querySelector('.rds-group__header semantic-query').getAttribute('query');
    expect(query).to.contain('VALUES ?linkProperty { crm:P189_approximates crm:P130_shows_features_of <http://www.w3.org/2004/02/skos/core#exactMatch>');
    const pc130 = 'crm:P01i_is_domain_of ?featuresLink . ?featuresLink a crm:PC130_shows_features_of ; crm:P02_has_range';
    expect(query).to.contain(pc130);
    const rowQueries = Array.from(element.querySelectorAll('.rds-group__actions semantic-query'))
      .map(node => node.getAttribute('query'));
    rowQueries.forEach(rowQuery => expect(rowQuery).to.contain('crm:P189_approximates crm:P130_shows_features_of <http://www.w3.org/2004/02/skos/core#exactMatch>'));
    // every status and duplicate query of the template follows the PC130 path too
    expect(source.match(/VALUES \?linkProperty \{/g).length).to.equal(source.split(pc130).length - 1);
  });

  it('removes a coreference through its link IRI, never with the record as the subject', async () => {
    const entryIri = 'https://sws.geonames.org/2950159/';
    const linkIri = `${recordIri}/coreference/b299236638f6b9c2603dda0a03e72ab6`;
    const element = await renderPartial(node => node.name === 'mp-event-target-template-render'
      && /-coreference-confirm-\{\{groupIndex\}\}$/.test(node.attribs.id || ''), 'confirm',
      {removals: [{link: linkIri, entry: entryIri,
                   placeBase: 'http://www.researchspace.org/resource/reference_data/b299236638f6b9c2603dda0a03e72ab6'}],
       recordIri, viewId: 'rds', linkProperty: `${crm}P189_approximates`});
    const form = element.querySelector('semantic-form');
    // the delete button of a form also removes the set items and LDP resource of its subject
    expect(form.getAttribute('subject')).to.equal(linkIri);
    const remove = jsonAttribute(form, 'fields')[0];
    expect(remove.selectPattern).to.contain(`BIND(<${entryIri}> AS ?value)`);
    // the form parses the insertPattern on delete too: an empty INSERT {} makes it throw
    expect(remove.insertPattern).to.match(/INSERT \{ \S+ \S+ \S+ \. \} WHERE \{ FILTER\(false\) \}/);
    // every branch starts from the constant IRIs of the record, the link, the entry and the
    // reference place: no BIND-computed subjects, which make Blazegraph scan the whole store
    expect(remove.deletePattern).to.match(/^DELETE \{ \?s \?p \?o \. \} WHERE \{/);
    expect(remove.deletePattern).not.to.contain('BIND(IRI(');
    expect(remove.deletePattern).to.contain(`<${linkIri}/assignment> <${linkIri}/assignment/primary_appellation>`);
    expect(remove.deletePattern).to.contain(`<${recordIri}> ?p <${entryIri}>`);
    expect(remove.deletePattern).to.contain(
      '<http://www.researchspace.org/resource/reference_data/b299236638f6b9c2603dda0a03e72ab6/primary_appellation>');
    expect(element.textContent).to.contain(entryIri);
  });

  it('passes the link IRI of a coreferenced entry on to the removal', async () => {
    const element = await render([group([gnd])]);
    const rowQuery = element.querySelector('.rds-group__actions semantic-query').getAttribute('query');
    expect(rowQuery).to.contain(
      `BIND(IRI(CONCAT("${recordIri}", "/coreference/", MD5("https://d-nb.info/gnd/4005728-8"))) AS ?link)`);
    // innerHTML encodes the quotes of the event data as &quot;
    const status = element.querySelector('.rds-group__actions semantic-query template').innerHTML.replace(/&quot;/g, '"');
    expect(status).to.contain(
      '"removals": [{"link": "{{bindings.0.link.value}}", "entry": "{{bindings.0.entry.value}}", "placeBase": "{{bindings.0.placeBase.value}}"}]');
  });

  it('offers "Remove all in group" once every entry of the group is linked', async () => {
    const linked = (iri: string) => ({
      entry: {value: iri}, link: {value: `${recordIri}/coreference/${iri.length}`},
      placeBase: {value: `http://www.researchspace.org/resource/reference_data/${iri.length}`}, total: {value: '2'},
    });
    const some = await renderGroupAction([gnd, wikidata, geonames], [linked('http://www.wikidata.org/entity/Q64'), linked('https://d-nb.info/gnd/4005728-8')]);
    expect(some.textContent).to.contain('Add all in group').and.not.to.contain('Remove all');
    const all = await renderGroupAction([gnd, wikidata], [linked('http://www.wikidata.org/entity/Q64'), linked('https://d-nb.info/gnd/4005728-8')]);
    const removeAll = all.querySelector('mp-event-trigger');
    expect(removeAll.textContent).to.contain('Remove all in group');
    expect(jsonAttribute(removeAll, 'data').removals.map((removal: any) => removal.entry))
      .to.deep.equal(['http://www.wikidata.org/entity/Q64', 'https://d-nb.info/gnd/4005728-8']);
  });

  it('removes several links in one delete, each from its own constant IRIs', async () => {
    const removals = ['https://sws.geonames.org/2950159/', 'http://www.wikidata.org/entity/Q64'].map((entry, i) => ({
      entry, link: `${recordIri}/coreference/${i}`, placeBase: `http://www.researchspace.org/resource/reference_data/${i}`,
    }));
    const element = await renderPartial(node => node.name === 'mp-event-target-template-render'
      && /-coreference-confirm-\{\{groupIndex\}\}$/.test(node.attribs.id || ''), 'confirm', {removals, recordIri, viewId: 'rds'});
    const remove = jsonAttribute(element.querySelector('semantic-form'), 'fields')[0];
    // the rendered pattern is valid SPARQL (the form reports a configuration error otherwise)
    expect(() => new SparqlJs.Parser().parse(sparqlPrefixes + remove.deletePattern)).not.to.throw();
    removals.forEach(removal => {
      expect(remove.deletePattern).to.contain(`<${removal.link}/assignment>`);
      expect(remove.deletePattern).to.contain(`<${recordIri}> ?p <${removal.entry}>`);
    });
    expect(element.textContent).to.contain('The links to');
  });
});

describe('Coreference with RDS for concepts (SKOS matches)', () => {
  const skos = 'http://www.w3.org/2004/02/skos/core#';
  const mapping = `${skos}mappingRelation`;
  const matches = ['exactMatch', 'closeMatch', 'broadMatch', 'narrowMatch', 'relatedMatch'];

  function renderConfirm(references: Array<{iri: string, name?: string, description?: string}>, options: object = {}) {
    return renderPartial(node => node.name === 'mp-event-target-template-render'
      && /-coreference-confirm-\{\{groupIndex\}\}$/.test(node.attribs.id || ''), 'confirm', {references, recordIri, viewId: 'rds', ...options});
  }

  function field(element: Element, id: string) {
    return jsonAttribute(element.querySelector('semantic-form'), 'fields').find((f: any) => f.id === id);
  }

  it('offers a menu of the five SKOS matches instead of "Add coreference"', async () => {
    const element = await renderPartial(node => node.name === 'semantic-query' && node.attribs.template === '{{> status}}',
      'status', {
        bindings: [{entry: {value: 'https://d-nb.info/gnd/4005728-8'}}],
        entry: gnd.split('|~|'), viewId: 'rds', recordIri, linkProperty: mapping,
      });
    expect(element.querySelector('bs-dropdown-button').getAttribute('title')).to.equal('Add coreference');
    const items = Array.from(element.querySelectorAll('bs-dropdown-button mp-event-trigger'));
    expect(items.map(item => jsonAttribute(item, 'data').matchProperty)).to.deep.equal(matches.map(m => skos + m));
    expect(items.map(item => item.textContent.trim())).to.deep.equal([
      'Add as exact match', 'Add as close match', 'Add as broader concept', 'Add as narrower concept', 'Add as related concept',
    ]);
    expect(jsonAttribute(items[0], 'data').references).to.deep.equal([
      {iri: 'https://d-nb.info/gnd/4005728-8', name: 'Berlin (GND)', description: gndDescription},
    ]);
  });

  it('offers the same menu for "Add all in group", with the references of the whole group', async () => {
    const element = await renderGroupAction([gnd, wikidata], [], {linkProperty: mapping});
    expect(element.querySelector('bs-dropdown-button').getAttribute('title')).to.equal('Add all in group');
    const narrower = Array.from(element.querySelectorAll('mp-event-trigger'))
      .map(item => jsonAttribute(item, 'data')).find(data => data.matchName === 'narrowMatch');
    expect(narrower.matchProperty).to.equal(`${skos}narrowMatch`);
    expect(narrower.references.map((reference: any) => reference.iri))
      .to.deep.equal(['http://www.wikidata.org/entity/Q64', 'https://d-nb.info/gnd/4005728-8']);
  });

  it('records the chosen SKOS match and labels the concept', async () => {
    const element = await renderConfirm([{iri: 'http://vocab.getty.edu/aat/300033618', name: 'paintings'}],
      {linkProperty: mapping, matchProperty: `${skos}narrowMatch`, matchName: 'narrowMatch', matchLabel: 'narrower concept'});
    expect(field(element, 'coreference').insertPattern).to.contain(`BIND(<${skos}narrowMatch> AS ?property)`);
    const label = field(element, 'coreferenceLabel').insertPattern;
    expect(label).to.contain(`BIND(<${skos}narrowMatch> AS ?property)`);
    expect(label).to.contain(`?place <${skos}prefLabel> ?prefLabel`);
    expect(element.textContent).to.contain('concepts that are the narrower concept of this concept (skos:narrowMatch)');
  });
});

describe('Coreferences of the record forms', () => {
  const sparql = (trig: string) => (trig.match(/sp#text> """([\s\S]*?)""" \./g) || []).join('\n');

  it('lists the coreferences in the Metadata tab of every form that includes it', () => {
    expect(metadataTab).to.contain('[[> rsp:FormCoreferences]]');
    expect(formCoreferences).to.contain('<semantic-form-composite-input for="entity_coreference"');
    // only for users who may use the dialog: without an input the form does not load the field
    expect(formCoreferences.replace(/\[\[!--[\s\S]*?--\]\]/g, '').trim())
      .to.match(/^\[\[#if \(hasPermission "reconciliation:rds"\)\]\][\s\S]*\[\[\/if\]\]$/);
    // the documentation of each link is serialised: the reference entry, the link and the status shown,
    // the rest hidden; the generated label ("Coreference of <record> with <IRI>") does not tell the entry
    ['coreference_label', 'coreference_carried_out_by', 'coreference_time_span', 'coreference_procedure']
      .forEach(id => expect(formCoreferences).to.contain(`<semantic-form-hidden-input for="${id}">`));
    expect(formCoreferences).to.contain('<semantic-form-select-input for="coreference_assigned" label="Reference entry" readonly=true>');
    expect(formCoreferences).to.contain('<semantic-form-select-input for="coreference_property" label="Link" readonly=true');
    expect(formCoreferences).to.contain('<semantic-form-select-input for="coreference_status"');
  });

  it('selects the assignments of the dialog and removes what the dialog\'s Remove removes', () => {
    const patterns = sparql(coreferenceKp);
    expect(patterns).to.contain('$subject crm:P140i_was_attributed_by ?value .\n    ?value crm:P33_used_specific_technique <http://www.researchspace.org/resource/system/vocab/resource_type/inline_rds_search>');
    const remove = /\[\[!-- Every branch starts from constant IRIs[\s\S]*?\{\{\/each\}\}/.exec(source)[0];
    // the kinds of triples both remove: the assignment and its nodes, the back-links, the link (direct,
    // P189 inverse, identifier, PC130 node and the links to it), the reference entry's class, labels and description
    const kinds = [
      'crm:P140i_was_attributed_by', 'crm:P33i_was_used_by', 'crm:P189i_is_approximated_by', 'crm:E42_Identifier',
      'crm:P01i_is_domain_of', 'crm:P02i_is_range_of', 'crm:E53_Place', 'skos/core#Concept', 'skos/core#prefLabel',
      'crm:P67i_is_referred_to_by', 'crm:P1_is_identified_by', 'http://www.researchspace.org/resource/reference_data',
    ];
    kinds.forEach(kind => {
      expect(remove, `dialog: ${kind}`).to.contain(kind);
      expect(patterns, `entity/coreference: ${kind}`).to.contain(kind);
    });
  });

  it('removes in the link fields only the link: the documentation goes with the Coreferences row', () => {
    const deletePattern = (kp: string) => {
      const node = /fields\/deletePattern> (_:[\w-]+);/.exec(kp)[1];
      const start = kp.indexOf('"""', kp.indexOf(`${node} a <http://spinrdf.org/sp#Query>`)) + 3;
      return kp.slice(start, kp.indexOf('"""', start));
    };
    [['approximates_place', approximatesKp], ['PC130_shows_features_of', pc130Kp], ['exact_match', exactMatchKp],
     ['entity/identifier', identifierKp]].forEach(([name, kp]) => {
      const remove = deletePattern(kp);
      expect(remove, name).not.to.contain('crm:P140_assigned_attribute_to');
      expect(remove, name).not.to.contain('reference_data');
      expect(remove, name).not.to.contain(' ;\n');
    });
    expect(deletePattern(exactMatchKp).replace(/\s+/g, ' ').trim())
      .to.equal('DELETE { $subject skos:exactMatch $value . } WHERE { $subject skos:exactMatch $value . }');
    expect(typeForm, 'types show the SKOS matches of the dialog').to.contain("<semantic-form-select-input for='exact_match'");
  });

  it('lists as other identifiers no appellations of the dedicated inputs (address, contact points, names)', () => {
    const dedicated = ['address_line', 'city', 'county', 'postcode', 'country', 'contact_point', 'user_email', 'appellation_also',
      'person_name_native_language'].map(type => `<http://www.researchspace.org/resource/system/vocab/appellation_type/${type}>`).join(' ');
    ['selectPattern', 'valueSetPattern', 'autosuggestionPattern'].forEach(pattern => {
      const node = new RegExp(`fields/${pattern}> (_:[\\w-]+);`).exec(identifierKp)[1];
      const start = identifierKp.indexOf('"""', identifierKp.indexOf(`${node} a <http://spinrdf.org/sp#Query>`)) + 3;
      const text = identifierKp.slice(start, identifierKp.indexOf('"""', start));
      expect(text, pattern).to.contain(`VALUES ?appellationType { ${dedicated} }`);
      // types without an input of their own (alternative name, family name) can still be identifiers
      expect(text, pattern).not.to.contain('appellation_type/alternative_name');
    });
  });

  it('removes without UNION, which deadlocks the ephedra federation the Place, Site and Organisation forms write to', () => {
    const deletePattern = (kp: string) => {
      const node = /fields\/deletePattern> (_:[\w-]+);/.exec(kp)[1];
      const start = kp.indexOf('"""', kp.indexOf(`${node} a <http://spinrdf.org/sp#Query>`)) + 3;
      return kp.slice(start, kp.indexOf('"""', start));
    };
    [['entity/coreference', coreferenceKp], ['coreference/time-span', timeSpanKp]].forEach(([name, kp]) => {
      const code = deletePattern(kp).split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
      expect(() => new SparqlJs.Parser().parse(sparqlPrefixes + code.replace(/\\"/g, '"')), `${name}: valid SPARQL`).not.to.throw();
      expect(code, name).not.to.match(/\bUNION\b/);
      // operations end with the closing brace of their WHERE (a ";" inside one separates predicates)
      const operations = code.split(/\}\s*;\s*\n(?=\s*DELETE)/);
      expect(operations.length, `${name}: operations`).to.be.greaterThan(1);
      // every operation is anchored on $subject or $value
      operations.forEach(operation => expect(operation, name).to.match(/\$(subject|value)/));
    });
  });
});

describe('Coreference with RDS patterns on Blazegraph', () => {
  it('uses EXISTS only as FILTER (NOT) EXISTS, never inside an expression', () => {
    // Blazegraph evaluates EXISTS inside an expression (e.g. FILTER(?a || NOT EXISTS {...}) or IF(EXISTS ...))
    // differently from the standard, which dropped the label and description of concepts; FILTER and
    // BOUND over an OPTIONAL do the same and are evaluated alike everywhere
    [source, coreferenceKp, approximatesKp, pc130Kp, exactMatchKp].forEach((text, index) => {
      const markup = text.replace(/\[\[!--[\s\S]*?--\]\]/g, '');
      const misuse = markup.match(/(\|\||&&|\(|,)\s*(NOT\s+)?EXISTS\s*\{/g) || [];
      expect(misuse, `file ${index}`).to.deep.equal([]);
    });
  });
});

