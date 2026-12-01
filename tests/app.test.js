const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load.js');

const app = loadApp();
// vm内で作られた配列・オブジェクトと比べるため、JSONにしてから厳密比較する
const same = (actual, expected) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);

test('esc: HTMLとして解釈される文字を変換する', () => {
  assert.equal(app.esc('<img onerror="x">&\''), '&lt;img onerror=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(app.esc(null), '');
});

test('fmt: 桁区切り・小数・null', () => {
  assert.equal(app.fmt(250000), '250,000');
  assert.equal(app.fmt(null), '-');
  assert.equal(app.fmt(1.5), '1.5');
});

test('fmtChg: 増減の表示', () => {
  assert.equal(app.fmtChg(null, 100), '');
  assert.match(app.fmtChg(100, 100), /±0/);
  assert.match(app.fmtChg(1500, 1000), /ch-up.*\+500/);
  assert.match(app.fmtChg(500, 1000), /ch-dn.*500/);
});

test('ymL: 年月ラベル(通常月・賞与)', () => {
  assert.equal(app.ymL('2026-04'), '2026年4月');
  assert.equal(app.ymL('2026-06B'), '2026年6月 賞与');
});

test('parseCSV: 年月・項目・金額を読み取る', () => {
  const ms = app.parseCSV('2026-04,基本給,250000\n2026-04,差引支給額,300000\n');
  assert.equal(ms['2026-04'].items['earnings.basic_salary'], 250000);
  assert.equal(ms['2026-04'].items['totals.net_pay'], 300000);
});

test('parseCSV: 金額に桁区切りカンマが含まれていても読み取る', () => {
  const ms = app.parseCSV('2026-04,基本給,250,000\n');
  assert.equal(ms['2026-04'].items['earnings.basic_salary'], 250000);
});

test('parseCSV: 引用符付きの金額("250,000")も読み取る', () => {
  const ms = app.parseCSV('2026-04,基本給,"250,000"\r\n2026-04,"差引支給額","300,000"\r\n2026-04,"住民税",""\r\n');
  assert.equal(ms['2026-04'].items['earnings.basic_salary'], 250000);
  assert.equal(ms['2026-04'].items['totals.net_pay'], 300000);
});

test('parseCSV: 賞与月(B)・不正な年月・数値でない金額・列不足', () => {
  const ms = app.parseCSV('2026-06B,基本給,100000\n2026/06,基本給,1\n2026-05,基本給,abc\n2026-05,基本給\n');
  assert.ok(ms['2026-06B']);
  assert.equal(ms['2026-06B'].items['earnings.basic_salary'], 100000);
  assert.equal(ms['2026/06'], undefined); // 年月の形式が不正な行は無視
  // 金額が数値でない行・列が足りない行は、項目として取り込まれない
  // (現状、数値でない金額の行だけは「項目なしの月」が作られる。既知の挙動として固定する)
  same(Object.keys(ms['2026-05'].items), []);
});

test('parseCSV: 未登録の項目は _unmapped として保持する(捨てない)', () => {
  const ms = app.parseCSV('2026-04,謎の手当ＺＺ,1234\n');
  assert.equal(ms['2026-04'].items['_unmapped.謎の手当ＺＺ'], 1234);
});

function month(net, base, soc, rtax) {
  return {
    items: {
      'totals.net_pay': net,
      'earnings.basic_salary': base,
      'deductions.social_total': soc,
      'deductions.resident_tax': rtax,
    },
    raw: [],
  };
}

test('checkChanges: 変化なしならフラグなし', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(300000, 250000, 40000, 10000) });
  same(app.checkChanges('2026-05'), []);
});

test('checkChanges: 最初の月・賞与月は対象外', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-04B': month(1, 1, 1, 1) });
  same(app.checkChanges('2026-04'), []);
  same(app.checkChanges('2026-04B'), []);
});

test('checkChanges: 手取りが5000円以上減ると要確認', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(294000, 250000, 40000, 10000) });
  const f = app.checkChanges('2026-05');
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'warn');
  assert.match(f[0].text, /6,000円 減/);
});

test('checkChanges: 手取りの減少が4,999円かつ5%未満ならフラグなし', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(295001, 250000, 40000, 10000) });
  same(app.checkChanges('2026-05'), []);
});

test('checkChanges: 手取りが5%以上減ると、金額が小さくても要確認', () => {
  app.setMonths({ '2026-04': month(20000, 250000, 40000, 10000), '2026-05': month(18900, 250000, 40000, 10000) });
  assert.equal(app.checkChanges('2026-05').length, 1);
});

test('checkChanges: 手取りが増えた場合はフラグなし', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(350000, 250000, 40000, 10000) });
  same(app.checkChanges('2026-05'), []);
});

test('checkChanges: 基本給の変化は crit', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(300000, 260000, 40000, 10000) });
  const f = app.checkChanges('2026-05');
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'crit');
  assert.match(f[0].text, /250,000円 → 260,000円/);
});

test('checkChanges: 社会保険料が1000円以上変わると要確認', () => {
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(300000, 250000, 41000, 10000) });
  const f = app.checkChanges('2026-05');
  assert.equal(f.length, 1);
  assert.match(f[0].text, /社会保険料/);
});

test('checkChanges: 住民税の変化は6月以外だけ参考表示', () => {
  app.setMonths({ '2026-05': month(300000, 250000, 40000, 10000), '2026-06': month(300000, 250000, 40000, 12000) });
  same(app.checkChanges('2026-06'), []);
  app.setMonths({ '2026-04': month(300000, 250000, 40000, 10000), '2026-05': month(300000, 250000, 40000, 12000) });
  const f = app.checkChanges('2026-05');
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'info');
});

test('checkChanges: 賞与月をはさんでも、前の通常月と比較する', () => {
  app.setMonths({
    '2026-05': month(300000, 250000, 40000, 10000),
    '2026-06B': month(900000, 250000, 90000, 10000),
    '2026-06': month(300000, 260000, 40000, 10000),
  });
  const f = app.checkChanges('2026-06');
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'crit');
});
