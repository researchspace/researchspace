/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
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

/**
 * Limits on the requests IIIF components make: a group of a few hundred images would otherwise
 * start a few hundred info.json requests and SPARQL queries at once, and one server that never
 * answers would keep the viewer loading for ever.
 */
import * as Kefir from 'kefir';

/** How many throttled requests run at once, over the whole page. */
export const MAX_CONCURRENT_REQUESTS = 8;

let active = 0;
const waiting: Array<() => void> = [];

function startWaiting() {
  while (active < MAX_CONCURRENT_REQUESTS && waiting.length) {
    waiting.shift()();
  }
}

/** The number of throttled requests running and waiting (for tests). */
export function throttleState(): { active: number; waiting: number } {
  return { active, waiting: waiting.length };
}

/**
 * The first value (or error) of factory(), started only when fewer than MAX_CONCURRENT_REQUESTS
 * throttled requests are running. Unsubscribing before it starts takes it out of the queue.
 * Use it for single requests only: one that waits for other throttled requests could wait for
 * a slot it holds itself.
 */
export function throttled<T>(factory: () => Kefir.Observable<T>): Kefir.Property<T> {
  return Kefir.stream<T>((emitter) => {
    let started = false;
    let released = false;
    let subscription: { unsubscribe(): void } | undefined;
    const release = () => {
      if (started && !released) {
        released = true;
        active--;
        startWaiting();
      }
    };
    const start = () => {
      started = true;
      active++;
      let observable: Kefir.Observable<T>;
      try {
        observable = factory();
      } catch (e) {
        observable = Kefir.constantError<any>(e);
      }
      subscription = observable
        .take(1)
        .takeErrors(1)
        .observe({
          value: (value) => emitter.emit(value),
          error: (error) => emitter.error(error),
          end: () => {
            release();
            emitter.end();
          },
        });
    };
    if (active < MAX_CONCURRENT_REQUESTS) {
      start();
    } else {
      waiting.push(start);
    }
    return () => {
      if (!started) {
        const index = waiting.indexOf(start);
        if (index >= 0) {
          waiting.splice(index, 1);
        }
      } else {
        if (subscription) {
          subscription.unsubscribe();
        }
        release();
      }
    };
  }).toProperty();
}

/** The first value of observable, or an error with message when there is none within ms. */
export function withTimeout<T>(observable: Kefir.Observable<T>, ms: number, message: string): Kefir.Property<T> {
  return Kefir.merge<T>([
    observable.take(1),
    Kefir.later(ms, undefined).flatMap(() => Kefir.constantError<any>(new Error(message))),
  ])
    .take(1)
    .takeErrors(1)
    .toProperty();
}
