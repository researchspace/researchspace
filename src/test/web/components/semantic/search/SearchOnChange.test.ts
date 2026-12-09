/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from 'chai';
import * as sinon from 'sinon';
import * as Immutable from 'immutable';

import { Rdf } from 'platform/api/rdf';
import {
  CompositeValue,
  ErrorKind,
  FieldDefinition,
  FieldError,
  FieldState,
  FieldValue,
} from 'platform/components/forms';
import {
  SearchOnChange,
  SearchOnChangeOptions,
  changedFields,
  unknownFields,
} from 'platform/components/semantic/search/web-components/SearchOnChange';

const definitions = Immutable.Map<string, FieldDefinition>(
  ['keyword', 'type', 'dataset'].map((id) => [id, { id } as FieldDefinition] as [string, FieldDefinition])
);

/** A form model with the given values per field: IRIs, or literals as {literal: ...}. */
function model(
  values: { [fieldId: string]: Array<string | { literal: string; label?: string }> },
  errors: FieldError[] = []
): CompositeValue {
  const fields = Immutable.Map<string, FieldState>(
    Object.keys(values).map(
      (fieldId) =>
        [
          fieldId,
          FieldState.set(FieldState.empty, {
            values: Immutable.List<FieldValue>(
              values[fieldId].map((value) =>
                typeof value === 'string'
                  ? FieldValue.fromLabeled({ value: Rdf.iri(value) })
                  : FieldValue.fromLabeled({ value: Rdf.literal(value.literal), label: value.label })
              )
            ),
          }),
        ] as [string, FieldState]
    )
  );
  return {
    type: CompositeValue.type,
    subject: Rdf.iri(''),
    definitions,
    fields,
    errors: Immutable.List(errors),
  };
}

const paris = { literal: 'paris' };
const empty = { literal: '' };
const required: FieldError = { kind: ErrorKind.Input, message: 'Required value' };

describe('SearchOnChange', () => {
  let clock: sinon.SinonFakeTimers;
  let ready: boolean;
  let current: CompositeValue;
  let searches: CompositeValue[];
  let validations: number;

  function create(options: Partial<SearchOnChangeOptions> = {}) {
    return new SearchOnChange({
      fieldIds: ['type', 'dataset'],
      delay: 0,
      isReady: () => ready,
      validate: () => {
        validations++;
        return current;
      },
      search: (validated) => searches.push(validated),
      ...options,
    });
  }

  /**
   * The form changes from its current model to the next one and, like SemanticForm
   * after every change of its model, reports its state.
   */
  function change(searchOnChange: SearchOnChange, next: CompositeValue) {
    changeOnly(searchOnChange, next);
    searchOnChange.formStateChanged();
  }

  /** The form changes its model; its state for the new model is not reported yet. */
  function changeOnly(searchOnChange: SearchOnChange, next: CompositeValue) {
    const previous = current;
    current = next;
    searchOnChange.formChanged(previous, next);
  }

  beforeEach(() => {
    clock = sinon.useFakeTimers();
    ready = true;
    current = model({ keyword: [paris], type: [], dataset: [] });
    searches = [];
    validations = 0;
  });

  afterEach(() => clock.restore());

  it('searches again when a listed field changes after a search', () => {
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    const person = model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] });
    change(searchOnChange, person);
    expect(searches).to.deep.equal([person]);
  });

  it('searches again when a listed field is cleared', () => {
    current = model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] });
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [paris], type: [], dataset: [] }));
    expect(searches).to.have.length(1);
  });

  it('does not search before a first search', () => {
    const searchOnChange = create();
    change(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    expect(searches).to.have.length(0);
    expect(validations, 'nothing is validated either').to.equal(0);
  });

  it('does not search when a field that is not listed changes', () => {
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [{ literal: 'berlin' }], type: [], dataset: [] }));
    expect(searches).to.have.length(0);
  });

  it('does not search when only the label of a value changes', () => {
    current = model({ keyword: [paris], type: [{ literal: 'Person' }], dataset: [] });
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [paris], type: [{ literal: 'Person', label: 'Person (loaded)' }], dataset: [] }));
    expect(searches).to.have.length(0);
  });

  it('drops the change quietly when the form cannot be submitted, and does not retry it', () => {
    const searchOnChange = create({ validate: () => model({ keyword: [empty], type: [], dataset: [] }, [required]) });
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [empty], type: ['http://example.com/Person'], dataset: [] }));
    searchOnChange.formStateChanged();
    expect(searches).to.have.length(0);
  });

  it('waits for the form to be ready, then searches once', () => {
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    ready = false;
    change(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    expect(searches, 'not while loading').to.have.length(0);
    searchOnChange.formStateChanged();
    expect(searches, 'still loading').to.have.length(0);
    ready = true;
    searchOnChange.formStateChanged();
    expect(searches).to.have.length(1);
    searchOnChange.formStateChanged();
    expect(searches, 'only once').to.have.length(1);
  });

  it('waits for the state of the form for the new model before searching', () => {
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    // the state known when the model changes is still the one of the previous model
    changeOnly(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    expect(searches, 'not with the state of the previous model').to.have.length(0);
    // the new value is being validated
    ready = false;
    searchOnChange.formStateChanged();
    expect(searches, 'not while validating').to.have.length(0);
    ready = true;
    searchOnChange.formStateChanged();
    expect(searches).to.have.length(1);
  });

  it('searches once for several changes before the form reports its state', () => {
    const searchOnChange = create();
    searchOnChange.searchExecuted();
    changeOnly(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    changeOnly(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: ['gnd'] }));
    searchOnChange.formStateChanged();
    searchOnChange.formStateChanged();
    expect(searches).to.deep.equal([current]);
  });

  it('searches once after the delay for several changes', () => {
    const searchOnChange = create({ fieldIds: ['keyword'], delay: 300 });
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [{ literal: 'p' }], type: [], dataset: [] }));
    clock.tick(200);
    change(searchOnChange, model({ keyword: [{ literal: 'pa' }], type: [], dataset: [] }));
    clock.tick(200);
    change(searchOnChange, model({ keyword: [{ literal: 'par' }], type: [], dataset: [] }));
    expect(searches, 'not while typing').to.have.length(0);
    searchOnChange.formStateChanged();
    expect(searches, 'not before the delay, even when the form is ready').to.have.length(0);
    clock.tick(300);
    expect(searches).to.have.length(1);
    expect(searches[0]).to.equal(current);
  });

  it('cancels a delayed search when the user searches explicitly', () => {
    const searchOnChange = create({ delay: 300 });
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    searchOnChange.searchExecuted();
    clock.tick(300);
    expect(searches).to.have.length(0);
  });

  it('cancels a delayed search when disposed', () => {
    const searchOnChange = create({ delay: 300 });
    searchOnChange.searchExecuted();
    change(searchOnChange, model({ keyword: [paris], type: ['http://example.com/Person'], dataset: [] }));
    searchOnChange.dispose();
    clock.tick(300);
    expect(searches).to.have.length(0);
  });
});

describe('SearchOnChange helpers', () => {
  it('compares the listed fields by their values', () => {
    const before = model({ keyword: [paris], type: ['http://example.com/Person'] });
    expect(changedFields(before, before, ['type'])).to.equal(false);
    expect(changedFields(before, model({ keyword: [paris], type: ['http://example.com/Group'] }), ['type'])).to.equal(true);
    expect(changedFields(before, model({ keyword: [paris], type: [] }), ['type'])).to.equal(true);
    expect(changedFields(undefined, before, ['type']), 'no previous model').to.equal(false);
    expect(changedFields(before, model({ keyword: [paris], type: [] }), []), 'no fields listed').to.equal(false);
  });

  it('finds the listed fields that the form does not define', () => {
    const form = model({ keyword: [paris] });
    expect(unknownFields(form, ['type', 'typo', 'dataset'])).to.deep.equal(['typo']);
    expect(unknownFields(form, undefined)).to.deep.equal([]);
  });
});
