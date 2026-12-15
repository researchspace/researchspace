/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from 'chai';
import * as sinon from 'sinon';
import * as Immutable from 'immutable';

import { Rdf } from 'platform/api/rdf';
import { CompositeValue, FieldDefinition, FieldError, FieldState, FieldValue } from 'platform/components/forms';
import { ResourceEditorForm } from 'platform/components/forms/ResourceEditorForm';
import { localeStorageTabs } from 'platform/components/ui/tabs/LocalStorageTab';

const definitions = Immutable.Map<string, FieldDefinition>(
  ['label', 'type'].map((id) => [id, { id } as FieldDefinition] as [string, FieldDefinition])
);

/** A model of the record with the given literal values per field. */
function model(values: { [fieldId: string]: string[] }): CompositeValue {
  const fields = Immutable.Map<string, FieldState>(
    Object.keys(values).map(
      (fieldId) =>
        [
          fieldId,
          FieldState.set(FieldState.empty, {
            values: Immutable.List<FieldValue>(
              values[fieldId].map((value) => FieldValue.fromLabeled({ value: Rdf.literal(value) }))
            ),
          }),
        ] as [string, FieldState]
    )
  );
  return {
    type: CompositeValue.type,
    subject: Rdf.iri('http://example.com/record'),
    definitions,
    fields,
    errors: FieldError.noErrors,
  };
}

describe('ResourceEditorForm reload', () => {
  let form: ResourceEditorForm;
  let setState: sinon.SinonStub;
  const loaded = model({ label: ['Berlin'], type: ['place'] });

  /** The form as loaded from the store, now showing the given model. */
  function showing(current: CompositeValue) {
    (form as any).initialState = { model: loaded, submitting: false };
    (form as any).state = { model: current, submitting: false, formKey: 2 };
  }

  beforeEach(() => {
    form = new ResourceEditorForm({ fields: [], id: 'record-form' } as any, {});
    setState = sinon.stub(form, 'setState');
  });

  it('reloads a form without unsaved changes, by mounting the form again', () => {
    // the same values as loaded, in a new model object (e.g. after an input reported its value)
    showing(model({ label: ['Berlin'], type: ['place'] }));
    expect(form.hasUnsavedChanges()).to.equal(false);
    form.reload();
    expect(setState.calledOnce).to.equal(true);
    const update = setState.firstCall.args[0]((form as any).state);
    expect(update).to.deep.equal({ model: undefined, modelState: undefined, formKey: 3 });
    expect((form as any).initialState, 'loaded again, onLoaded sets it').to.equal(undefined);
  });

  it('keeps a form with unsaved changes as it is', () => {
    showing(model({ label: ['Berlin, capital'], type: ['place'] }));
    expect(form.hasUnsavedChanges()).to.equal(true);
    form.reload();
    expect(setState.called).to.equal(false);
    expect((form as any).initialState.model).to.equal(loaded);
  });

  it('keeps a form where a value was removed or cleared', () => {
    // one of two values removed
    (form as any).initialState = { model: model({ label: ['Berlin', 'Berlin, capital'], type: ['place'] }), submitting: false };
    (form as any).state = { model: model({ label: ['Berlin'], type: ['place'] }), submitting: false };
    expect(form.hasUnsavedChanges(), 'removed').to.equal(true);
    // a field cleared
    showing(model({ label: ['Berlin'], type: [] }));
    expect(form.hasUnsavedChanges(), 'cleared').to.equal(true);
    // a field left out of the model
    showing(model({ label: ['Berlin'] }));
    expect(form.hasUnsavedChanges(), 'missing').to.equal(true);
    form.reload();
    expect(setState.called).to.equal(false);
  });

  it('opens the selected tab again after the reload', () => {
    showing(loaded);
    (form as any).state = { ...(form as any).state, defaultTab: 'metadata', tabSource: 'record-tabs' };
    form.reload();
    expect(localeStorageTabs.getTabKeyBySource('record-tabs')).to.equal('metadata');
  });

  it('reloads when another component changed the resource it shows, not another one', () => {
    showing(loaded);
    form.reloadIfShowing('http://example.com/other');
    expect(setState.called, 'another resource').to.equal(false);
    form.reloadIfShowing('http://example.com/record');
    expect(setState.calledOnce, 'its resource').to.equal(true);
  });

  it('keeps a form with an image viewer in it, which reloading would reload too', () => {
    showing(loaded);
    sinon.stub(form as any, 'containsImageViewer').returns(true);
    form.reloadIfShowing('http://example.com/record');
    expect(setState.called).to.equal(false);
  });

  it('keeps unsaved changes when another component changed the resource', () => {
    showing(model({ label: ['Berlin, capital'], type: ['place'] }));
    form.reloadIfShowing('http://example.com/record');
    expect(setState.called).to.equal(false);
  });

  it('does nothing before the form is loaded or while it is saved', () => {
    form.reload();
    expect(setState.called, 'not loaded').to.equal(false);
    showing(loaded);
    (form as any).state = { ...(form as any).state, submitting: true };
    form.reload();
    expect(setState.called, 'saving').to.equal(false);
  });
});
