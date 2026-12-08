/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { CompositeValue, FieldValue, readyToSubmit } from 'platform/components/forms';

export interface SearchOnChangeOptions {
  /** IDs of the fields whose change runs the search again. */
  readonly fieldIds: ReadonlyArray<string>;
  /**
   * Time in milliseconds to wait after the last change before searching, so that
   * typing in a text field searches once instead of on every keystroke. 0 searches
   * right away.
   */
  readonly delay: number;
  /** Whether the form has finished loading and validating its values. */
  readonly isReady: () => boolean;
  /** The current model of the form, validated, without showing the errors. */
  readonly validate: () => CompositeValue;
  /** Runs the search with the validated model. */
  readonly search: (model: CompositeValue) => void;
}

/**
 * Runs a form-based search again when one of the given fields changes, once the
 * user has searched:
 *
 * - a change is kept while the form is loading or validating, and searched for once
 *   the form is ready, so that the results do not lag behind the inputs;
 * - when the form cannot be submitted (e.g. a required keyword is empty), the change
 *   is dropped quietly: the errors are shown only by an explicit search;
 * - several changes within the delay result in one search.
 */
export class SearchOnChange {
  private searched = false;
  private pending = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: SearchOnChangeOptions) {}

  /** To be called on every search, explicit or not. */
  searchExecuted() {
    this.searched = true;
    this.pending = false;
    this.clearTimer();
  }

  /** To be called with the previous and the new model, once the new one is in place. */
  formChanged(previous: CompositeValue | undefined, next: CompositeValue) {
    if (!this.searched || !changedFields(previous, next, this.options.fieldIds)) {
      return;
    }
    this.pending = true;
    this.clearTimer();
    if (this.options.delay > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.searchIfPending();
      }, this.options.delay);
    } else {
      this.searchIfPending();
    }
  }

  /** To be called when the loading/validation state of the form changes. */
  formStateChanged() {
    this.searchIfPending();
  }

  dispose() {
    this.clearTimer();
  }

  private searchIfPending() {
    if (!this.pending || this.timer !== undefined || !this.options.isReady()) {
      return;
    }
    this.pending = false;
    const model = this.options.validate();
    if (readyToSubmit(model, () => true)) {
      this.options.search(model);
    }
  }

  private clearTimer() {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

/** The IDs of the given fields that are not defined in the form. */
export function unknownFields(model: CompositeValue, fieldIds: ReadonlyArray<string> | undefined): string[] {
  return (fieldIds || []).filter((fieldId) => !model.definitions.has(fieldId));
}

/** Whether the values of any of the given fields differ between the two models. */
export function changedFields(
  previous: CompositeValue | undefined,
  next: CompositeValue,
  fieldIds: ReadonlyArray<string> | undefined
): boolean {
  if (!previous || !fieldIds || fieldIds.length === 0) {
    return false;
  }
  return fieldIds.some((fieldId) => valuesOf(previous, fieldId) !== valuesOf(next, fieldId));
}

/**
 * The values of a field as text, compared by their RDF terms only, so that e.g. a label
 * loaded for a selected value is not a change.
 */
function valuesOf(model: CompositeValue, fieldId: string): string {
  const field = model.fields.get(fieldId);
  if (!field) {
    return '';
  }
  return field.values
    .map((value) => {
      const node = FieldValue.asRdfNode(value);
      return node ? node.toString() : '';
    })
    .join('\n');
}
