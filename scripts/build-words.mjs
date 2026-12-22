// Kaynak metin dosyalarından shared/data/words_tr.json üretir ve doğrular.
// Kullanım: npm run words:build   (sadece doğrulama için: npm run words:check)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = (f) => fileURLToPath(new URL(f, import.meta.url));
const MIN_PER_LEVEL = 150;
const LEVELS = [1, 2, 3, 4];
/** Harry Potter modunun seviyesiz havuzlarında gereken en az kelime. */
const MIN_HP = { anlatma: 400, cizme: 200, kukla: 250, onbes: 300 };
/** Aynı Harry Potter kelimesi en fazla bu kadar oyun modunda bulunabilir. */
const MAX_HP_MODES = 2;
const checkOnly = process.argv.includes('--check');
const errors = [];

const norm = (s) => s.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N} ]/gu, '').trim();

function readLines(file) {
  return readFileSync(dir(file), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}
function readList(file) {
  return readLines(file).flatMap((l) => l.split(',')).map((s) => s.trim()).filter(Boolean);
}

/** Her mod için 4 seviye: en az 150 kelime, mod içinde seviyeler arası dahil tekrar yok. */
function checkLevels(mode, lists, key = (x) => x) {
  const seen = new Map();
  lists.forEach((list, i) => {
    const name = `${mode} seviye ${i + 1}`;
    if (list.length < MIN_PER_LEVEL) errors.push(`${name}: ${list.length} kelime var, en az ${MIN_PER_LEVEL} olmalı`);
    for (const item of list) {
      const w = key(item);
      const k = norm(w);
      if (w.length > 40) errors.push(`${name}: çok uzun "${w}"`);
      if (seen.has(k)) errors.push(`${name}: "${w}" zaten ${seen.get(k)} içinde`);
      else seen.set(k, name);
    }
  });
}

const parseTabu = (line) => {
  const [word, rest = ''] = line.split('|');
  return { word: word.trim(), forbidden: rest.split(',').map((s) => s.trim()).filter(Boolean) };
};
const splitWords = (line) => line.split(',').map((s) => s.trim()).filter(Boolean);

/** Harry Potter dosyası: `@n` satırı seviyeyi belirler (0 = yalnızca Harry Potter modu). */
function readHp(mode, parse) {
  let level = 0;
  const items = [];
  for (const line of readLines(`words_src_hp_${mode}.txt`)) {
    if (line.startsWith('@')) level = Number(line.slice(1));
    else for (const item of [parse(line)].flat()) items.push({ level, item });
  }
  return items;
}

const wordOf = (x) => (typeof x === 'string' ? x : x.word);

/** Harry Potter kelimelerini Normal modun seviyelerine ekler; orada zaten olan kelime atlanır. */
function withHp(levels, hpItems) {
  const seen = new Set(levels.flat().map((x) => norm(wordOf(x))));
  return levels.map((list, i) => [...list, ...hpItems.filter((h) => h.level === i + 1 && !seen.has(norm(wordOf(h.item)))).map((h) => h.item)]);
}

const hpItems = {
  anlatma: readHp('anlatma', parseTabu),
  cizme: readHp('cizme', splitWords),
  kukla: readHp('kukla', (l) => l),
  onbes: readHp('onbes', splitWords),
};
const hp = Object.fromEntries(Object.entries(hpItems).map(([m, items]) => [m, items.map((h) => h.item)]));
for (const [mode, list] of Object.entries(hp)) {
  if (list.length < MIN_HP[mode]) errors.push(`hp ${mode}: ${list.length} kelime var, en az ${MIN_HP[mode]} olmalı`);
  const seen = new Set();
  for (const w of list.map(wordOf)) {
    if (w.length > 40) errors.push(`hp ${mode}: çok uzun "${w}"`);
    if (seen.has(norm(w))) errors.push(`hp ${mode}: "${w}" tekrar ediyor`);
    seen.add(norm(w));
  }
}

const hpModes = new Map();
for (const [mode, list] of Object.entries(hp)) {
  for (const w of list.map(wordOf)) hpModes.set(norm(w), [...(hpModes.get(norm(w)) ?? []), mode]);
}
for (const [w, modes] of hpModes) {
  if (modes.length > MAX_HP_MODES) errors.push(`hp: "${w}" ${modes.length} modda var (${modes.join(', ')}), en fazla ${MAX_HP_MODES} olmalı`);
}

const anlatma = withHp(LEVELS.map((lv) => readLines(`words_src_anlatma_${lv}.txt`).map(parseTabu)), hpItems.anlatma);
checkLevels('anlatma', anlatma, (c) => c.word);
[...anlatma, hp.anlatma].forEach((list, i) => {
  for (const c of list) {
    if (c.forbidden.length !== 6) errors.push(`anlatma ${i < 4 ? `seviye ${i + 1}` : 'hp'}: "${c.word}" için ${c.forbidden.length} yasaklı kelime var, 6 olmalı`);
    if (new Set(c.forbidden.map(norm)).size !== c.forbidden.length) errors.push(`anlatma ${i < 4 ? `seviye ${i + 1}` : 'hp'}: "${c.word}" yasaklıları tekrar ediyor`);
    const parts = norm(c.word).split(' ');
    for (const f of c.forbidden) {
      const nf = norm(f);
      if (parts.includes(nf) || norm(c.word) === nf) errors.push(`anlatma ${i < 4 ? `seviye ${i + 1}` : 'hp'}: "${c.word}" kendi yasaklısı "${f}" ile aynı`);
    }
  }
});

const cizme = withHp(LEVELS.map((lv) => readList(`words_src_cizme_${lv}.txt`)), hpItems.cizme);
const onbes = withHp(LEVELS.map((lv) => readList(`words_src_onbes_${lv}.txt`)), hpItems.onbes);
checkLevels('cizme', cizme);
checkLevels('onbes', onbes);

const kukla = withHp(LEVELS.map((lv) => readLines(`words_src_kukla_${lv}.txt`)), hpItems.kukla);
checkLevels('kukla', kukla);

if (errors.length) {
  console.error(errors.slice(0, 200).map((e) => '✗ ' + e).join('\n') + (errors.length > 200 ? `\n… +${errors.length - 200} hata` : ''));
  process.exit(1);
}

/** Harry Potter kelimelerinin okunur listesi: kelime, çıktığı oyun modları, Normal moddaki seviyesi. */
function hpTable() {
  const LABEL = { anlatma: 'Anlatma', onbes: '15 Kelime', cizme: 'Çizme', kukla: 'Kukla' };
  const rows = new Map();
  for (const mode of Object.keys(LABEL)) {
    for (const { item } of hpItems[mode]) {
      // Normal havuzdaki gerçek yeri: kelime orada önceden de varsa kendi seviyesinde kalmıştır.
      const level = 1 + { anlatma, cizme, kukla, onbes }[mode].findIndex((list) => list.some((x) => norm(wordOf(x)) === norm(wordOf(item))));
      const row = rows.get(norm(wordOf(item))) ?? { word: wordOf(item), modes: [], levels: [] };
      row.modes.push(LABEL[mode]);
      if (level > 0) row.levels.push(`${LABEL[mode]} ${level}`);
      rows.set(norm(row.word), row);
    }
  }
  const sorted = [...rows.values()].sort((a, b) => a.word.localeCompare(b.word, 'tr'));
  const shared = sorted.filter((r) => r.modes.length > 1);
  return [
    '# Harry Potter kelimeleri',
    '',
    `${sorted.length} farklı kelime. ${Object.entries(LABEL).map(([m, l]) => `${l}: ${hp[m].length}`).join(' · ')}.`,
    'Son sütun boşsa kelime yalnızca Harry Potter modunda çıkar.',
    '',
    `## İki oyun modunda birden olan kelimeler (${shared.length})`,
    '',
    '| # | Kelime | Oyun modu |',
    '|---|---|---|',
    ...shared.map((r, i) => `| ${i + 1} | ${r.word} | ${r.modes.join(', ')} |`),
    '',
    '## Bütün kelimeler',
    '',
    '| # | Kelime | Oyun modu | Normal moddaki seviyesi |',
    '|---|---|---|---|',
    ...sorted.map((r, i) => `| ${i + 1} | ${r.word} | ${r.modes.join(', ')} | ${r.levels.join(', ')} |`),
    '',
  ].join('\n');
}

const out = { version: 3, anlatma, cizme, kukla, onbes, hp };
const json = JSON.stringify(out) + '\n';
if (checkOnly) {
  const current = readFileSync(dir('../shared/data/words_tr.json'), 'utf8');
  if (current !== json) {
    console.error('✗ words_tr.json kaynak dosyalarla uyumsuz, `npm run words:build` çalıştır.');
    process.exit(1);
  }
} else {
  writeFileSync(dir('../shared/data/words_tr.json'), json);
  writeFileSync(dir('../docs/harry-potter-kelimeler.md'), hpTable());
}
console.log(`✓ ${['anlatma', 'cizme', 'kukla', 'onbes'].map((m) => `${m}: ${out[m].map((l) => l.length).join('/')} (hp: ${hp[m].length})`).join(' · ')}`);
