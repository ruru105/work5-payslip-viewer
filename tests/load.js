// work5-payslip-viewer.html 内の <script> を、ブラウザなしで読み込むテスト用ヘルパー。
// DOM・pdf.js・Chart.js はダミーに差し替え、CSV解析と前月比較チェックなどのロジックだけを検証する。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeStub() {
  const fn = function () {};
  const stub = new Proxy(fn, {
    get: (_, prop) => (prop === Symbol.toPrimitive ? () => '' : stub),
    apply: () => stub,
    construct: () => stub,
    set: () => true,
  });
  return stub;
}

function loadApp() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'work5-payslip-viewer.html'), 'utf8');
  // 外部ライブラリ(src付き)を除いた、最後のインラインscriptが本体
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const code = scripts[scripts.length - 1];
  const stub = makeStub();
  const ctx = vm.createContext({
    document: stub,
    window: stub,
    navigator: stub,
    pdfjsLib: stub,
    Chart: stub,
    atob,
    console,
  });
  vm.runInContext(code, ctx);
  // const で宣言された状態 S にテストから触れるようにする
  ctx.setMonths = (months) => {
    Object.assign(ctx, { __m: months });
    vm.runInContext('S.months = __m;', ctx);
  };
  return ctx;
}

module.exports = { loadApp };
