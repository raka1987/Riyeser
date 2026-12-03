// 2.5.0 Pay rules engine (payrules.js): overtime, weekend / night rates, public holidays
const test = require('node:test'), assert = require('node:assert');
const P = require('../payrules');
const R = o => P.normalize({ ...P.DEFAULT_RULES, ...o });
const sh = (d, a, b, paid, d2) => ({ clock_in: `${d}T${a}`, clock_out: `${d2 || d}T${b}`, paid_hours: paid });
const ctx = (o = {}) => ({ rules: R(), holidays: [], from: '2026-11-23', to: '2026-11-29', week_start: 1, day_hours: 8, history: [], ...o });
const L = (r, k) => (r.lines.find(l => l.key === k) || {}).hours || 0;
test('8h weekday: all ordinary', () => { const r = P.compute([sh('2026-11-23', '09:00', '17:00', 8)], ctx()); assert.equal(r.ordinary_hours, 8); assert.equal(r.lines.length, 0); });
test('11h day: 8 ord, 2 @1.5, 1 @2', () => { const r = P.compute([sh('2026-11-24', '07:00', '18:00', 11)], ctx()); assert.equal(r.ordinary_hours, 8); assert.equal(L(r, 'ot:1.5'), 2); assert.equal(L(r, 'ot:2'), 1); });
test('double shift same day counts together', () => { const r = P.compute([sh('2026-11-24', '06:00', '11:00', 5), sh('2026-11-24', '16:00', '22:00', 6)], ctx()); assert.equal(r.ordinary_hours, 8); assert.equal(L(r, 'ot:1.5'), 2); assert.equal(L(r, 'ot:2'), 1); assert.match(r.warnings[0], /2 shifts/); });
test('weekly over 40', () => { const s = ['23','24','25','26','27'].map(d => sh(`2026-11-${d}`, '08:00', '17:00', 9)); const r = P.compute(s, ctx({ rules: R({ daily: { on: false } }) })); assert.equal(r.ordinary_hours, 40); assert.equal(L(r, 'wot:1.5'), 5); });
test('Sunday x2, Saturday x1.5', () => { const r = P.compute([sh('2026-11-28', '09:00', '13:00', 4), sh('2026-11-29', '09:00', '13:00', 4)], ctx()); assert.equal(L(r, 'day:6:1.5'), 4); assert.equal(L(r, 'day:0:2'), 4); assert.equal(r.ordinary_hours, 0); });
test('Sunday overtime: day rate 2 beats step 1.5, and the overtime hours stay overtime (not ordinary Sunday hours)', () => {
  const r = P.compute([sh('2026-11-29', '07:00', '17:00', 10)], ctx()); assert.equal(L(r, 'day:0:2'), 8); assert.equal(L(r, 'ot:0:2'), 2);
  const F = require('../funds'); assert.ok(F.isOvertime('ot:0:2')); assert.ok(F.isOvertime('wot:6:1.5')); assert.ok(!F.isOvertime('day:0:2'));
});
test('weekly overtime on a Saturday keeps an overtime key', () => {
  const s = ['23', '24', '25', '26', '27'].map(d => sh(`2026-11-${d}`, '08:00', '16:00', 8)).concat([sh('2026-11-28', '08:00', '12:00', 4)]);
  const r = P.compute(s, ctx({ rules: R({ daily: { on: false }, days: { on: true, rates: { 0: 2, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1.75 } } }) }));
  assert.equal(r.ordinary_hours, 40); assert.equal(L(r, 'wot:6:1.75'), 4);
});
test('overnight shift belongs to start day', () => { const r = P.compute([sh('2026-11-24', '21:00', '06:00', 9, '2026-11-25')], ctx({ rules: R({ night: { on: true, from: '22:00', to: '06:00', rate: 1.25 } }) })); assert.equal(L(r, 'ot:1.5'), 1); assert.equal(L(r, 'night:1.25'), 7.11); assert.equal(r.ordinary_hours, 0.89); });
test('night minutes window', () => { assert.equal(P.nightMinutes('2026-11-24T21:00', '2026-11-25T06:00', '22:00', '06:00'), 480); assert.equal(P.nightMinutes('2026-11-24T09:00', '2026-11-24T17:00', '22:00', '06:00'), 0); });
test('holiday worked x2', () => { const r = P.compute([sh('2026-11-25', '09:00', '19:00', 10)], ctx({ holidays: [{ date: '2026-11-25', name: 'Test Day' }] })); assert.equal(L(r, 'holw:2026-11-25'), 10); assert.equal(r.ordinary_hours, 0); });
test('holiday worked plus normal day', () => { const hist = ['2026-10-28','2026-11-04','2026-11-11','2026-11-18'].map(d => ({ date: d, paid_hours: 7.5 }));
  const r = P.compute([sh('2026-11-25', '09:00', '13:00', 4)], ctx({ history: hist, holidays: [{ date: '2026-11-25', name: 'T' }], rules: R({ holiday_worked: { on: true, rate: 1.5, plus_normal_day: true } }) }));
  assert.equal(L(r, 'holw:2026-11-25'), 4); assert.equal(L(r, 'holn:2026-11-25'), 7.5); assert.equal(r.extra_hours, 7.5); });
test('holiday off on usual day: paid normal day', () => { const hist = ['2026-11-04','2026-11-11','2026-11-18'].map(d => ({ date: d, paid_hours: 8 }));
  const r = P.compute([], ctx({ history: hist, holidays: [{ date: '2026-11-25', name: 'T' }] })); assert.equal(L(r, 'holo:2026-11-25'), 8); });
test('holiday off not usual day: not paid', () => { const r = P.compute([], ctx({ holidays: [{ date: '2026-11-25', name: 'T' }] })); assert.equal(r.lines.length, 0); assert.match(r.warnings[0], /isn't a day they usually work/); });
test('need day before and after', () => { const hist = ['2026-11-03','2026-11-04','2026-11-10','2026-11-11','2026-11-17','2026-11-18','2026-11-24'].map(d => ({ date: d, paid_hours: 8 }));
  const rules = R({ holiday_off: { on: true, usual_day_only: true, need_day_before_after: true } }), H = [{ date: '2026-11-25', name: 'T' }];
  // usual days Tue+Wed: day before = Tue 24 (worked), day after = Tue 1 Dec (not worked yet)
  let r = P.compute([], ctx({ history: hist, holidays: H, rules })); assert.equal(r.lines.length, 0);
  r = P.compute([], ctx({ history: [...hist, { date: '2026-12-01', paid_hours: 8 }], holidays: H, rules })); assert.equal(L(r, 'holo:2026-11-25'), 8); });
test('min overtime', () => { const r = P.compute([sh('2026-11-24', '09:00', '17:30', 8.5)], ctx({ rules: R({ min_overtime_hours: 1 }) })); assert.equal(L(r, 'ot:1.5'), 1); assert.equal(r.extra_hours, 0.5); });
test('own daily start', () => { const r = P.compute([sh('2026-11-24', '08:00', '18:00', 10)], ctx({ ot_after_day: 9 })); assert.equal(r.ordinary_hours, 9); assert.equal(L(r, 'ot:1.5'), 1); });
test('normalize clamps and keeps last step open', () => { const n = P.normalize({ daily: { steps: [{ hours: 3, rate: 1.5 }, { hours: 4, rate: 99 }] }, weekly: { after_hours: -5 } }); assert.equal(n.daily.steps[1].hours, null); assert.equal(n.daily.steps[1].rate, 1.5); assert.equal(n.weekly.after_hours, 40); assert.equal(n.confirmed, false); });
test('holidaysOf sorts and dedupes', () => { assert.deepEqual(P.holidaysOf('[{"date":"2026-12-25","name":"X"},{"date":"2026-01-01"},{"date":"bad"}]').map(h => h.date), ['2026-01-01', '2026-12-25']); });
