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

import * as D from 'react-dom-factories';

import * as styles from './ColorByControl.scss';
import { ColorByConfig } from './Tileset3dColorBy';

export interface Map3dSwitch {
  label: string;
  on: boolean;
  onToggle: () => void;
}

/**
 * The 3D switches box (top right): the `color-by` switch, with its legend while it is on, then any
 * other switches (one per line). `config` may be undefined when there is no `color-by`.
 */
export function renderColorByControl(
  config: ColorByConfig | undefined,
  on: boolean,
  onToggle: () => void,
  switches: Map3dSwitch[] = []
) {
  if (!config && !switches.length) {
    return null;
  }
  const swatch = (color: string, label: string) =>
    D.li(
      { key: label, className: styles.colorByLegendItem },
      D.span({ className: styles.colorBySwatch, style: { backgroundColor: color } }),
      label
    );
  const toggle = (s: Map3dSwitch) =>
    D.label(
      { key: s.label, className: styles.colorByToggle, style: { display: 'block' } },
      D.input({ type: 'checkbox', checked: s.on, onChange: s.onToggle }),
      ' ' + s.label
    );
  return D.div(
    { className: styles.colorByControl },
    config && toggle({ label: config.label, on, onToggle }),
    config &&
      on &&
      D.ul(
        { key: 'legend', className: styles.colorByLegend, 'aria-label': config.label + ' legend' },
        ...config.classes.slice().reverse().map((c) => swatch(c.color, c.label)),
        swatch(config.missing.color, config.missing.label)
      ),
    ...switches.map(toggle)
  );
}
