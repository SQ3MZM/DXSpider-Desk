// Review of DXSpider's crontab on opening: things that silently do not work or may come as a surprise.
import { t } from './i18n.js';

const TIME = /^\s*(?:[\d*,/-]+\s+){5}\S/;
const SKIP = /^\s*(#|$)|^\s*LOCALE\s*=/i;
const BARE_UPDATE = /(run_cmd\s*\(\s*(['"])\s*check_build)\s*(\2\s*\))/;

// Returns remarks and the corrected text. Saves nothing.
export function review(text) {
  const notes = [];
  const out = [];
  let first = 0; // number of the job line that the next one may belong to
  let parts = 0;
  const close = () => { if (parts) notes.push(t`Wiersz ${first} jest rozbity na kilka (razem ${parts + 1}). DXSpider wymaga całego zadania w jednym wierszu, więc teraz ono nie działa.`); parts = 0; };
  text.split('\n').forEach((l, i) => {
    if (first && !SKIP.test(l) && !TIME.test(l)) { out.push(`${out.pop().trimEnd()} ${l.trim()}`); parts++; return; }
    close();
    first = !SKIP.test(l) && TIME.test(l) ? i + 1 : 0;
    if (first && BARE_UPDATE.test(l)) {
      notes.push(t`Wiersz ${i + 1}: DXSpider aktualizuje się sam, bez robienia kopii. Z „check_build Y 10” zrobi ją przedtem i zostawi 10 ostatnich. Na serwerze musi być program rsync.`);
      out.push(l.replace(BARE_UPDATE, '$1 Y 10$3'));
    } else out.push(l);
  });
  close();
  return { notes, fixed: out.join('\n') };
}
