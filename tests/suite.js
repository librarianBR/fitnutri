// Mini estrutura de testes compartilhada. Com ?report, envia o resultado para ferramentas/testar.py.
const results = [];
const show = () => { document.getElementById('out').textContent = results.join('\n'); };
const add = (pass, name, detail = '') => { results.push(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : detail}`); show(); };

export const suite = () => ({
  ok: (name, cond) => add(Boolean(cond), name),
  eq: (name, got, want) => add(JSON.stringify(got) === JSON.stringify(want), name, ` -> ${JSON.stringify(got)} != ${JSON.stringify(want)}`),
  throws(name, fn, part = '') {
    let msg = null;
    try { fn(); } catch (e) { msg = e.message; }
    add(msg !== null && msg.includes(part), name, ` -> ${msg}`);
  },
});

export function finish() {
  const fails = results.filter((r) => r.startsWith('FAIL')).length;
  results.push(`FIM ${results.length - fails} ok, ${fails} falhas`);
  show();
  if (new URLSearchParams(location.search).has('report')) fetch('/__resultado', { method: 'POST', body: results.join('\n') });
}
const crash = (e) => { results.push(`FAIL erro não tratado: ${e.reason?.stack ?? e.error?.stack ?? e.message}`); finish(); };
addEventListener('error', crash);
addEventListener('unhandledrejection', crash);
