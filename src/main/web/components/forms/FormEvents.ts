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
   * semantic-form fires this event when resource is removing
   */
    'Form.ResourceRemoving': { iri: string };

  /**
   * semantic-form fires this event when resource is removed
   */
  'Form.ResourceRemoved': { iri: string };

  /**
   * Semantic-*-input fires this event when its content is updated
   */
  'Form.InputUpdated': { text: string };

  /**
   * Don't perform persistance, just run it without saving and send the output with event.
   */
  'Form.DryRunResults': Record<string, any>;


  // listens
  /**
   * Triggers remove resource action, iri needs to match current subject.
   */
  'Form.RemoveResource': { iri: string };

  /**
   * Triggers save action on the current form
   */
  'Form.Save': { }

  /**
   * Triggers concat text to selected text
   * 
   * type = 'concat' | 'update'
   * 
   * 'concat' => adds to the default value the text data
   * 'update' => rewrites completely the value with the text data
   *
   * Optional, for one event sent to several inputs:
   * values => text per target input id, used instead of `text`
   * scope => CSS selector; only the input whose closest `scope` element contains the
   *          last element clicked or focused in the form is updated (repeated inputs)
   *
   * Listened to by text, autocomplete and date inputs that have an `id`.
   */
  'Form.UpdateInput': {
    text?: string,
    language?: string,
    type: string,
    values?: { [inputId: string]: string },
    scope?: string,
  }
}
const event: EventMaker<FormEventData> = EventMaker;

export const FormResourceCreated = event('Form.ResourceCreated');
export const FormResourceUpdated = event('Form.ResourceUpdated');
export const FormResourceRemoving = event('Form.ResourceRemoving');
export const FormResourceRemoved = event('Form.ResourceRemoved');
export const FormDryRunResults = event('Form.DryRunResults');
export const FormInputUpdated = event('Form.InputUpdated');

export const FormRemoveResource = event('Form.RemoveResource');
export const FormSave = event('Form.Save');
export const FormInputConcat = event('Form.UpdateInput')
