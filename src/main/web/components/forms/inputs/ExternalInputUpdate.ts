/**
 * ResearchSpace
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

import { Component } from 'react';
import { findDOMNode } from 'react-dom';

import { Cancellation } from 'platform/api/async';
import { listen, trigger, BuiltInEvents } from 'platform/api/events';
import { FormEventData, FormInputConcat } from '../FormEvents';

export type FormInputUpdateData = FormEventData['Form.UpdateInput'];

/**
 * Last element clicked or focused inside a semantic form. Dialogs opened from a form
 * render outside it, so clicks inside a dialog leave this pointing at the opener.
 */
let lastFormInteraction: Element | null = null;

function rememberFormInteraction(event: Event) {
  const target = event.target;
  if (target instanceof Element && target.closest('.semantic-form')) {
    lastFormInteraction = target;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', rememberFormInteraction, true);
  document.addEventListener('focusin', rememberFormInteraction, true);
}

/**
 * Text that a `Form.UpdateInput` event sets on the input with this `id`, or `undefined`
 * when the event is not for it:
 * - `values[id]`, when the event carries `values` (one event for several inputs);
 *   otherwise `text`;
 * - with `scope` (a CSS selector), only the input whose closest `scope` element also
 *   contains the last element clicked or focused in a form, e.g. the repeated
 *   instance a dialog was opened from.
 * An event without `values` and `scope` behaves as before.
 */
export function textForInput(input: Component<any, any>, id: string, data: FormInputUpdateData): string | undefined {
  const text = data.values ? data.values[id] : data.text;
  if (text === undefined) {
    return undefined;
  }
  if (data.scope) {
    const node = findDOMNode(input);
    const root = node instanceof Element ? node.closest(data.scope) : null;
    if (!(root && lastFormInteraction && root.contains(lastFormInteraction))) {
      return undefined;
    }
  }
  return text;
}

export interface PublishedInputValue {
  /** IRI or literal value of the input, '' when empty. */
  value: string;
  label: string;
}

/** Last value an input published to each target, for targets that mount later. */
const lastPublished = new Map<string, PublishedInputValue>();

/**
 * Sends the value of an input to `targets` as `Component.TemplateUpdate`
 * (e.g. to `mp-event-target-template-render`) and remembers it for them.
 */
export function publishInputValue(source: string, targets: ReadonlyArray<string>, data: PublishedInputValue) {
  targets.forEach((target) => lastPublished.set(target, data));
  trigger({ eventType: BuiltInEvents.ComponentTemplateUpdate, source, targets, data });
}

/**
 * Value last published by a form input to `target`, if any. Only set by
 * `publishInputValue`, so targets of other events are not affected.
 */
export function lastPublishedInputValue(target: string): PublishedInputValue | undefined {
  return lastPublished.get(target);
}

/**
 * Listens to `Form.UpdateInput` sent to `id` and calls `apply` with the text for this input.
 * Does nothing when the input has no `id`.
 */
export function listenToInputUpdates(
  input: Component<any, any>,
  id: string | undefined,
  cancellation: Cancellation,
  apply: (text: string, data: FormInputUpdateData) => void
) {
  if (!id) {
    return;
  }
  cancellation.map(listen({ target: id, eventType: FormInputConcat })).observe({
    value: (event) => {
      const text = textForInput(input, id, event.data);
      if (text !== undefined) {
        apply(text, event.data);
      }
    },
  });
}
