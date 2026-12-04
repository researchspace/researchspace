import { assert } from 'chai';

import { colorByValue, ColorByConfig } from 'platform/components/semantic/map-advanced/Tileset3dColorBy';
import { buildModel, selectAt } from 'platform/components/semantic/map-advanced/Tileset3dModel';

describe('Tileset3dColorBy', () => {
  const config: ColorByConfig = {
    label: 'Colour by value',
    classes: [
      { max: 20, color: '#a', label: '1–20' },
      { max: 100, color: '#b', label: '21–100' },
    ],
    missing: { color: '#none', label: 'No value' },
  };

  it('picks the first class whose max holds the value, the last above all', () => {
    assert.equal(colorByValue(20, config), '#a');
    assert.equal(colorByValue(21, config), '#b');
    assert.equal(colorByValue(500, config), '#b');
  });

  it('gives the missing colour to absent or non-numeric values', () => {
    assert.equal(colorByValue(null, config), '#none');
    assert.equal(colorByValue(undefined, config), '#none');
    assert.equal(colorByValue(NaN, config), '#none');
  });

  it('follows the interval active at the year', () => {
    const rules = {
      selection: 'snapshot' as 'snapshot',
      beforeFirstObservation: 'placeholder' as 'placeholder',
      unmatched: 'none' as 'none',
      identifierSeparator: '.',
    };
    const model = buildModel(
      [{ id: 'A', group: 'G15', url: 'a', years: [1600] }],
      [
        { identifier: 'G15.1', start: '1500', end: '1700', colorValue: 90 },
        { identifier: 'G15.2', start: '1701', end: '1900', colorValue: null },
      ],
      rules
    );
    const at = (year: number | null) => selectAt(year, model, rules).groups['G15'] as any;
    assert.equal(at(1650).colorValue, 90);
    assert.isNull(at(1800).colorValue);
    assert.isUndefined(at(null).colorValue);
  });
});
