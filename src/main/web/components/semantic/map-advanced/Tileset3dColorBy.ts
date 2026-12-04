/**
 * ResearchSpace
 * Copyright (C) 2020, © Trustees of the British Museum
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

/** One class of the scale: values up to `max` (inclusive) get `color`. */
export interface ColorByClass {
  max: number;
  color: string;
  label: string;
}

/** `color-by` of a <tileset-3d-source>: how to colour each model by its interval's `?colorValue`. */
export interface ColorByConfig {
  /** Label of the switch, e.g. "Colour by survey year". */
  label: string;
  /** Classes by ascending `max`; a value above the last one takes the last colour. */
  classes: ColorByClass[];
  /** Colour and legend label of intervals without a value. */
  missing: { color: string; label: string };
}

export function colorByValue(value: number | null | undefined, config: ColorByConfig): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return config.missing.color;
  }
  const found = config.classes.find((c) => value <= c.max);
  return (found || config.classes[config.classes.length - 1]).color;
}
