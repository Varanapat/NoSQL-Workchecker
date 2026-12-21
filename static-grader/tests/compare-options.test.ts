import test from 'node:test';
import assert from 'node:assert/strict';
import { compareToExpect, makeExpect } from '../src/core/fingerprint';
import type { ResultSet } from '../../neo4j-homework-grader-backend/src/grader/compare';

const rs = (columns: string[], rows: any[][]): ResultSet => ({ columns, rows });
const exp = rs(['title', 'released'], [['A', 1995], ['B', 1997], ['C', 2003], ['D', 2003], ['E', 2003]]);

for (const withRows of [true, false]) {
  const how = withRows ? 'with shown rows' : 'hash only';

  test(`orderKeys: ties may swap, a wrong sort may not (${how})`, async () => {
    const e = await makeExpect(exp, true, withRows, { orderKeys: [1] });
    const o = { orderMatters: true, orderKeys: [1], ignoreColumnNames: true };
    assert.equal((await compareToExpect(e, exp, o)).match, true);
    assert.equal((await compareToExpect(e, rs(['t', 'y'], [['A', 1995], ['B', 1997], ['E', 2003], ['C', 2003], ['D', 2003]]), o)).match, true, 'ties swapped');
    const desc = await compareToExpect(e, rs(['t', 'y'], [['C', 2003], ['D', 2003], ['E', 2003], ['B', 1997], ['A', 1995]]), o);
    assert.equal(desc.match, false); assert.match(desc.reasons.join(), /row order/i);
    const other = await compareToExpect(e, rs(['t', 'y'], [['A', 1995], ['B', 1997], ['C', 2003], ['D', 2003], ['X', 2003]]), o);
    assert.equal(other.match, false, 'different rows');
  });

  test(`without orderKeys the row order is strict (${how})`, async () => {
    const e = await makeExpect(exp, true, withRows);
    const swapped = rs(['title', 'released'], [['A', 1995], ['B', 1997], ['D', 2003], ['C', 2003], ['E', 2003]]);
    assert.equal((await compareToExpect(e, swapped, { orderMatters: true })).match, false);
  });

  test(`unorderedLists: list members in any order, but different members fail (${how})`, async () => {
    const e = await makeExpect(rs(['d', 'actors'], [['x', ['a', 'b', 'c']], ['y', ['d']]]), false, withRows, { unorderedLists: true });
    const o = { orderMatters: false, unorderedLists: true };
    assert.equal((await compareToExpect(e, rs(['d', 'actors'], [['y', ['d']], ['x', ['c', 'a', 'b']]]), o)).match, true);
    assert.equal((await compareToExpect(e, rs(['d', 'actors'], [['x', ['a', 'b']], ['y', ['d']]]), o)).match, false);
    // ไม่เปิดตัวเลือก: ลำดับใน list มีผล
    const strict = await makeExpect(rs(['d', 'actors'], [['x', ['a', 'b', 'c']]]), false, withRows);
    assert.equal((await compareToExpect(strict, rs(['d', 'actors'], [['x', ['c', 'a', 'b']]]), { orderMatters: false })).match, false);
  });
}
