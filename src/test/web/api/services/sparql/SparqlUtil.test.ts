/**
 * ResearchSpace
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

import { assert } from 'chai';
import { SparqlUtil } from 'platform/api/sparql';

describe('SparqlUtils', () => {
  const TEST_QUERY = 'Hello   (!)world';
  it(`makeLuceneQuery('${TEST_QUERY}', escape, tokenize) => 'Hello* \\(\\!\\)world*'.`, () => {
    assert.equal(SparqlUtil.makeLuceneQuery(TEST_QUERY).value, 'Hello* \\(\\!\\)world*');
    assert.equal(SparqlUtil.makeLuceneQuery(TEST_QUERY, true, true).value, 'Hello* \\(\\!\\)world*');
  });
  it(`makeLuceneQuery('${TEST_QUERY}', escape, !tokenize) => 'Hello \\(\\!\\)world'.`, () => {
    assert.equal(SparqlUtil.makeLuceneQuery(TEST_QUERY, true, false).value, 'Hello \\(\\!\\)world');
  });
  it(`makeLuceneQuery('${TEST_QUERY}, !escape, tokenize) => 'Hello* (!)world*'.`, () => {
    assert.equal(SparqlUtil.makeLuceneQuery(TEST_QUERY, false, true).value, 'Hello* (!)world*');
  });
  it(`makeLuceneQuery('${TEST_QUERY}', !escape, !tokenize) => 'Hello (!)world'.`, () => {
    assert.equal(SparqlUtil.makeLuceneQuery(TEST_QUERY, false, false).value, 'Hello (!)world');
  });
  it('makeLuceneQuery drops stop words, which the full-text index leaves out', () => {
    assert.equal(SparqlUtil.makeLuceneQuery('NMW A 25071.4').value, 'NMW* 25071.4*');
    assert.equal(SparqlUtil.makeLuceneQuery('View of the Castle').value, 'View* Castle*');
  });
  it('makeLuceneQuery keeps stop words when the input has nothing else', () => {
    assert.equal(SparqlUtil.makeLuceneQuery('The').value, 'The*');
  });
  it('makeLuceneQuery keeps stop words when not tokenizing', () => {
    assert.equal(SparqlUtil.makeLuceneQuery('View of Castle', true, false).value, 'View of Castle');
  });
});
