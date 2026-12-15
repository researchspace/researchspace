/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 * Copyright (C) 2020, © Trustees of the British Museum
 * Copyright (C) 2015-2019, metaphacts GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

import { EventMaker } from 'platform/api/events';

export interface FormEventData {
  // triggers
  /**
   * If the post-action='event' for SemanticFormComponent, Component fires this event after a
   * new form is submitted
   */
  'Form.ResourceCreated': { iri: string };
  /**
   * If the post-action='event' for SemanticFormComponent.
   * Component fires this event on each update of the form including creation
   */
  'Form.ResourceUpdated': { iri: string };

  /**
   * If the post-action='event' for SemanticFormComponent.
   * Fired in addition to Form.ResourceUpdated, but only when the save actually
   * changed the persisted model (i.e. the diff between the loaded and the saved
   * model is not empty). Use it for side effects that must not run on no-op saves,
   * e.g. recording a modification event.
   */
  'Form.ResourceModified': { iri: string };

  /**
   * semantic-form fires this event when resource is removing
   */
    'Form.ResourceRemoving': { iri: string };

  /**
   * semantic-form fires this event when resource is removed
   */
  'Form.ResourceRemoved': { iri: string };

  /**
   * Don't perform persistance, just run it without saving and send the output with event.
   */
  'Form.DryRunResults': Record<string, any>;

  /**
   * semantic-form fires this event when it has loaded the data of the resource,
   * i.e. when it is ready to save or remove the resource
   */
  'Form.Loaded': { iri: string };

  /**
   * semantic-form fires this event instead of `Form.Loaded` when the data of the
   * resource could not be loaded completely (errors in the form configuration or
   * in field queries): the resource cannot be saved or removed with this form.
   */
  'Form.LoadFailed': { iri: string; message: string };


  // listens
  /**
   * Triggers remove resource action, iri needs to match current subject.
   */
  'Form.RemoveResource': { iri: string };

  /**
   * Triggers save action on the current form
   */
  'Form.Save': { };

  /**
   * Reloads the values of the current form from the store, e.g. after another
   * component changed the resource. Ignored while the form has unsaved changes,
   * so that they are not lost. Saving the form then keeps the other changes with
   * SPARQL persistence, which writes only what changed in the form; LDP
   * persistence rewrites the whole resource, so it would overwrite them.
   */
  'Form.Reload': { };

  /**
   * Another component changed this resource (e.g. the image viewer renamed the resources an image
   * region represents): every form showing it reloads, as with Form.Reload, unless it has unsaved
   * changes or contains an image viewer (which reloading would reload too). Sent to all forms,
   * without targets.
   */
  'Form.ResourceChanged': { iri: string };
}
const event: EventMaker<FormEventData> = EventMaker;

export const FormResourceCreated = event('Form.ResourceCreated');
export const FormResourceUpdated = event('Form.ResourceUpdated');
export const FormResourceModified = event('Form.ResourceModified');
export const FormResourceRemoving = event('Form.ResourceRemoving');
export const FormResourceRemoved = event('Form.ResourceRemoved');
export const FormDryRunResults = event('Form.DryRunResults');
export const FormLoaded = event('Form.Loaded');
export const FormLoadFailed = event('Form.LoadFailed');

export const FormRemoveResource = event('Form.RemoveResource');
export const FormSave = event('Form.Save');
export const FormReload = event('Form.Reload');
export const FormResourceChanged = event('Form.ResourceChanged');
