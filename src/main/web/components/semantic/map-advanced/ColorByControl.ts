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

/** `color-by` switch for the 3D models, with its legend while it is on. */
export function renderColorByControl(config: ColorByConfig, on: boolean, onToggle: () => void) {
  const swatch = (color: string, label: string) =>
    D.li(
      { key: label, className: styles.colorByLegendItem },
      D.span({ className: styles.colorBySwatch, style: { backgroundColor: color } }),
      label
    );
  return D.div(
    { className: styles.colorByControl },
    D.label(
      { className: styles.colorByToggle },
      D.input({ type: 'checkbox', checked: on, onChange: onToggle }),
      ' ' + config.label
    ),
    on &&
      D.ul(
        { className: styles.colorByLegend, 'aria-label': config.label + ' legend' },
        ...config.classes.slice().reverse().map((c) => swatch(c.color, c.label)),
        swatch(config.missing.color, config.missing.label)
      )
  );
}
