// Runs on the server what the form shows. The commands are built here, from the same templates;
// from the browser we accept only the form fields.
import { t } from '../public/i18n.js';
import { appendFile, readFile } from 'node:fs/promises';
import { dataFile, makeData } from './data.js';
import { ACTIONS, newChange, newNode, newUser } from '../public/generate.js';

const logFile = () => process.env.ACTION_LOG || dataFile('dziennik.log');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The answer expected from DXSpider (English, the default). A command that is not on this list will not be sent.
export function expected(command, call, kind) {
  const c = esc(call);
  const table = [
    [`create/user ${c}`, `^User ${c} has been created|^${c} already exists in`],
    [`spoof ${c} set/name .+`, `^spoof ${c}: Your name is now `],
    [`spoof ${c} set/qth .+`, `^spoof ${c}: Your QTH is now `],
    [`spoof ${c} set/qra [A-X0-9]+`, `^spoof ${c}: Your QRA Locator is now `],
    [`set/register ${c}`, `^${c} (created and )?registered`],
    [`set/password ${c} \\S+`, `^Password set or changed for ${c}`],
    [`set/sshkey ${c} \\S+ \\S+`, `^SSH public key for ${c} (set|unchanged)`],
    [`set/(spider|ccluster|arcluster|clx|dxnet|node) ${c}`, `^${c} (set|created) as .*Node`],
    [`show/station ${c}`, `^[^:*]{1,20}: ${c}( |$)`],
    [`show/node ${c}`, `^\\s*${c}\\s`],
    [`connect ${c}`, `^connection to ${c} started`],
  ];
  // Changes and removals, only from the "Change or remove" form.
  if (kind === 'change') table.push(
    [`unset/password ${c}`, `^Password removed for ${c}`],
    [`unset/sshkey ${c}`, `^SSH public key for ${c} removed|^${c} has no SSH public key`],
    [`set/lockout ${c}`, `^${c} (Created and )?Locked out`],
    [`unset/lockout ${c}`, `^${c} Unlocked`],
    [`disconnect ${c}`, `^Channel ${c} disconnected|^No Channel, but connection ${c} |^${c} not connected locally`],
    [`set/register ${c}`, `^${c} (created and )?registered`],
    [`unset/register ${c}`, `^${c} unregistered`],
    [`set/privilege [0-9] ${c}`, `^Privilege level changed on ${c}`],
    [`delete/user ${c}`, `^User ${c} has been deleted`],
  );
  const hit = table.find(([cmd]) => new RegExp(`^${cmd}$`).test(command));
  return hit && new RegExp(hit[1]);
}

export function plan(kind, input) {
  const { errors, blocks } = { user: newUser, node: newNode, change: newChange }[kind](input);
  if (Object.keys(errors).length) return { errors };
  const call = String(input.call).trim().toUpperCase();
  const steps = blocks.flatMap((b) => {
    if (b.run === 'ssh') return [{ where: 'ssh', title: b.title, script: b.text }];
    if (b.run === 'console') return b.text.split('\n').map((command) => ({ where: 'console', title: command, command, expect: expected(command, call, kind) }));
    return [];
  });
  if (!steps.length || steps.some((s) => s.where === 'console' && !s.expect)) throw new Error(t('Niedozwolona komenda'));
  return { errors, call, steps };
}

export const consequence = (action) => ACTIONS[action][1];

export function hider(input) {
  const secrets = [input.password, input.theirPassword].map((s) => String(s ?? '').trim()).filter(Boolean);
  return (text) => secrets.reduce((t, s) => t.split(s).join('***'), text);
}

export async function log(line) {
  await makeData();
  await appendFile(logFile(), `${new Date().toISOString()} ${line.replace(/[\r\n]+/g, ' | ')}\n`);
}

// From the action log: which change a given backup was made before (file name -> description).
export function reasons(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    let m;
    if ((m = /^\S+ KOPIA (AUTO )?\S*\/(\S+)$/.exec(line))) map.set(m[2], m[1] ? t('nic, automatyczna') : t('nic, zrobiona na życzenie'));
    else if ((m = /^\S+ START (user|node|restore|update|change (\w+)) (\S+) na \S+, kopia: \S*\/(\S+)$/.exec(line))) {
      const what = { user: t('dodanie użytkownika'), node: t('dodanie noda'), restore: t('przywrócenie pliku'), update: t('aktualizacja DXSpidera') }[m[1]] ?? (Object.hasOwn(ACTIONS, m[2]) ? ACTIONS[m[2]][0] : t('zmiana'));
      map.set(m[4], `${what}: ${m[3]}`);
    }
  }
  return map;
}
export const readReasons = async () => { try { return reasons(await readFile(logFile(), 'utf8')); } catch { return new Map(); } };
