// Dla i18n.test.js: teksty opakowane w t oraz polskie teksty, których nikt nie opakował.
const acorn = require('internal/deps/acorn/acorn/dist/acorn');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
// Skrypty dla serwera, wpisy dziennika czytane przez program i wiadomość po polsku dla polskiego użytkownika.
const FINE = /KONIEC|\$\(|\bexit 1\b|sqlite|^(ogłoszenie \(|wiadomość do|usunięcie wiadomości)|^(Cześć!|Stare już nie działa\.|BŁĄD|brak, za zgodą)$|^Nowe hasło dla/;
const files = ['lib', 'public'].flatMap((d) => readdirSync(join(root, d)).filter((f) => f.endsWith('.js') && !['en.js', 'i18n.js'].includes(f)).map((f) => join(d, f)));
const wrapped = new Set();
const bare = [];
for (const file of files) {
  const text = (x) => (x.type === 'Literal' ? x.value : x.quasis.map((q, i) => q.value.cooked + (i < x.expressions.length ? `{${i}}` : '')).join(''));
  const isText = (x) => x?.type === 'TemplateLiteral' || (x?.type === 'Literal' && typeof x.value === 'string');
  (function walk(x) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.type === 'CallExpression' && (x.callee.name === 'log' || x.callee.object?.name === 'console')) return;
    if (x.type === 'CallExpression' && x.callee.name === 't' && isText(x.arguments[0])) { wrapped.add(text(x.arguments[0])); return; }
    if (x.type === 'TaggedTemplateExpression' && x.tag.name === 't') { wrapped.add(text(x.quasi)); walk(x.quasi.expressions); return; }
    if (isText(x)) { const s = text(x); if (/[ąćęłńóśźż]/i.test(s) && !FINE.test(s)) bare.push(`${file}: ${s.slice(0, 100)}`); }
    for (const k in x) if (typeof x[k] === 'object') walk(x[k]);
  })(acorn.parse(readFileSync(join(root, file), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }));
}
process.stdout.write(JSON.stringify({ wrapped: [...wrapped], bare }));
