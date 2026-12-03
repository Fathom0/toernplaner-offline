/* Mini-Testrahmen für den Browser. Tests: TEST.test('Name', async () => { TEST.ok(...); }) */
'use strict';
window.TEST = {
  cases: [],
  test(name, fn) { this.cases.push({ name, fn }); },
  ok(cond, msg = 'Bedingung nicht erfüllt') { if (!cond) throw new Error(msg); },
  eq(a, b, msg) { if (a !== b) throw new Error(`${msg || 'eq'}: erwartet ${JSON.stringify(b)}, erhalten ${JSON.stringify(a)}`); },
  close(a, b, eps = 1e-6, msg) { if (!(Math.abs(a - b) <= eps)) throw new Error(`${msg || 'close'}: erwartet ${b} ± ${eps}, erhalten ${a}`); },
  async run(filter) {
    const out = document.getElementById('out'); let pass = 0, fail = 0;
    const only = filter ? this.cases.filter(c => c.name.toLowerCase().includes(filter.toLowerCase())) : this.cases;
    for (const c of only) {
      const li = document.createElement('li');
      try { const t0 = performance.now(); await c.fn(); pass++; li.className = 'pass'; li.textContent = `✓ ${c.name} (${Math.round(performance.now() - t0)} ms)`; }
      catch (e) { fail++; li.className = 'fail'; li.textContent = `✗ ${c.name}: ${e.message}`; console.error(c.name, e); }
      out.appendChild(li);
    }
    const sum = `${fail ? 'FAIL' : 'PASS'} ${pass}/${pass + fail}`;
    document.getElementById('sum').textContent = sum; document.title = sum;
    window.TEST_RESULT = { pass, fail };
  },
};
