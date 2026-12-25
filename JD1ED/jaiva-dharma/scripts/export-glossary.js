// Exports glossary.md as a readable reference (DOCX + PDF): entries grouped into sections, the
// "Ne:" (forms not to use) and "Pozor:" parts on their own lines, a short key to the declension patterns.
// Usage (from jaiva-dharma/): node scripts/export-glossary.js [output-basename]   (OUT_DIR=dir to change the folder)
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { Document, Packer, Paragraph, TextRun, AlignmentType, Table, TableRow, TableCell, WidthType, BorderStyle } = require('docx');

const ROOT = path.resolve(__dirname, '..');
const base = process.argv[2] || 'jaiva-dharma-slovnik-a-pravidla';
const OUT = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : ROOT;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FONT = 'Times New Roman';
const src = fs.readFileSync(path.join(ROOT, 'glossary.md'), 'utf8');

// ---------- parse ----------
const [tablePart, rulesPart = ''] = src.split(/^## Pravidla úpravy textu\s*$/m);
const entries = tablePart.split('\n').filter(l => /^\|/.test(l) && !/^\|\s*Termín/.test(l) && !/^\|-/.test(l))
  .map(l => l.replace(/^\|\s*|\s*\|\s*$/g, '').split(/\s+\|\s+/))
  .map(([term, cs, note = '']) => ({ term, cs, note }));

const rules = [];
let cur = null, inCode = false;
for (const line of rulesPart.split('\n')) {
  const t = line.replace(/^ {3}/, '');
  if (/^```/.test(t.trim())) { inCode = !inCode; if (inCode) cur.parts.push({ code: [] }); continue; }
  if (inCode) { cur.parts[cur.parts.length - 1].code.push(t); continue; }
  const m = line.match(/^(\d+)\.\s+(.*)$/);
  if (m) { cur = { n: m[1], parts: [{ text: m[2] }] }; rules.push(cur); continue; }
  if (cur && t.trim()) cur.parts.push({ text: t.trim() });
}

// sections (the glossary itself stays one flat table; grouping is only for reading)
const PLACES = /Māyāpur|Vaikuṇṭh|Vṛndāvan|Śāntipur|Saptagrām|Kuliyā|předložky/;
const PHRASES = /^(constituted|\(dát|spontaneous|temporary|stupeň)/;
const sections = [
  { title: 'Sanskrtské termíny a jejich skloňování', items: entries.filter(e => !PLACES.test(e.term) && !PHRASES.test(e.term)) },
  { title: 'Místa', items: entries.filter(e => PLACES.test(e.term)) },
  { title: 'Slova a obraty', items: entries.filter(e => PHRASES.test(e.term)) },
];

// a note split into lines: main text, then "Ne: …" and "Pozor: …" on their own
function splitNote(note) {
  return note.split(/\s+(?=\*\*Ne\*\*:|Pozor:)/).map(s => s.trim()).filter(Boolean);
}
// **bold** / *italic* → segments
function inline(s) {
  return s.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).filter(Boolean).map(p =>
    /^\*\*/.test(p) ? { t: p.slice(2, -2), b: true } : /^\*[^*]/.test(p) ? { t: p.slice(1, -1), i: true } : { t: p });
}

const PATTERNS = [
  ['hrad', 'mužský rod neživotný', 'hrad – bez hradu – k hradu – vidím hrad – o hradu – s hradem'],
  ['pán', 'mužský rod životný', 'pán – bez pána – k pánovi – vidím pána – o pánovi – s pánem'],
  ['žena', 'ženský rod', 'žena – bez ženy – k ženě – vidím ženu – o ženě – se ženou'],
];
const INTRO = 'Přehled závazných tvarů a pravidel pro český překlad Jaiva Dharmy. U každého hesla je uvedeno, jak se ' +
  'termín píše česky, jeho rod a skloňování; řádek „Ne“ uvádí tvary, které se už nepoužívají. ' +
  'Zdrojem je soubor glossary.md – tento dokument se z něj generuje.';

// ---------- DOCX ----------
const pt = n => n * 2;
const run = (seg, size = 11, extra = {}) => new TextRun({ text: seg.t, bold: seg.b, italics: seg.i, size: pt(size), font: FONT, ...extra });
const runs = (s, size, extra) => inline(s).map(seg => run(seg, size, extra));
const P = (children, opts = {}) => new Paragraph({ children, spacing: { after: 80, line: 290 }, ...opts });
const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

const ch = [];
ch.push(P([new TextRun({ text: 'Jaiva Dharma – slovník a pravidla překladu', bold: true, size: pt(18), font: FONT })],
  { alignment: AlignmentType.CENTER, spacing: { after: 240 } }));
ch.push(P(runs(INTRO, 11), { alignment: AlignmentType.JUSTIFIED, spacing: { after: 240, line: 290 } }));
ch.push(P([new TextRun({ text: 'Vzory skloňování použité v hesle', bold: true, size: pt(13), font: FONT })], { spacing: { before: 120, after: 120 } }));
ch.push(new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: PATTERNS.map(([v, rod, forms]) => new TableRow({ children: [
    new TableCell({ width: { size: 15, type: WidthType.PERCENTAGE }, children: [P([run({ t: v, b: true })])] }),
    new TableCell({ width: { size: 25, type: WidthType.PERCENTAGE }, children: [P([run({ t: rod })])] }),
    new TableCell({ width: { size: 60, type: WidthType.PERCENTAGE }, children: [P([run({ t: forms, i: true })])] }),
  ] })),
}));

for (const sec of sections) {
  if (!sec.items.length) continue;
  ch.push(P([new TextRun({ text: sec.title, bold: true, size: pt(14), font: FONT })], { spacing: { before: 360, after: 160 }, keepNext: true }));
  for (const e of sec.items) {
    ch.push(P([...runs(e.term, 12, { bold: true }), new TextRun({ text: '   →   ', size: pt(12), font: FONT }), ...runs(e.cs, 12)],
      { spacing: { before: 200, after: 60 }, keepNext: true, border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB', space: 6 } } }));
    const lines = splitNote(e.note);
    lines.forEach((l, i) => ch.push(P(runs(l, 11), { indent: { left: 340 }, keepNext: i < lines.length - 1, alignment: AlignmentType.LEFT })));
  }
}

if (rules.length) {
  ch.push(P([new TextRun({ text: 'Pravidla úpravy textu', bold: true, size: pt(14), font: FONT })], { spacing: { before: 360, after: 160 }, keepNext: true }));
  for (const r of rules) {
    r.parts.forEach((p, i) => {
      if (p.code) {
        p.code.filter(l => l.trim()).forEach(l => ch.push(P([new TextRun({ text: l, size: pt(10.5), font: 'Courier New' })],
          { indent: { left: 680 }, spacing: { after: 0, line: 260 }, keepNext: true })));
        ch.push(P([], { spacing: { after: 60 } }));
      } else {
        ch.push(P(i === 0 ? [new TextRun({ text: r.n + '. ', bold: true, size: pt(11), font: FONT }), ...runs(p.text, 11)] : runs(p.text, 11),
          { indent: { left: 340 }, spacing: { before: i === 0 ? 200 : 0, after: 100, line: 290 }, alignment: AlignmentType.JUSTIFIED }));
      }
    });
  }
}

const doc = new Document({
  creator: 'Jaiva Dharma – český překlad', title: 'Jaiva Dharma – slovník a pravidla překladu',
  styles: { default: { document: { run: { font: FONT, size: pt(11) } } } },
  sections: [{ properties: { page: { margin: { top: 1300, bottom: 1300, left: 1300, right: 1300 } } }, children: ch }],
});

// ---------- HTML → PDF ----------
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const h = s => inline(s).map(g => g.b ? `<b>${esc(g.t)}</b>` : g.i ? `<i>${esc(g.t)}</i>` : esc(g.t)).join('');
const html = [];
html.push(`<h1>Jaiva Dharma – slovník a pravidla překladu</h1><p class="intro">${h(INTRO)}</p>`);
html.push(`<h3>Vzory skloňování použité v hesle</h3><table class="vzory">${PATTERNS.map(([v, r, f]) =>
  `<tr><td><b>${v}</b></td><td>${r}</td><td><i>${f}</i></td></tr>`).join('')}</table>`);
for (const sec of sections) {
  if (!sec.items.length) continue;
  html.push(`<h2>${esc(sec.title)}</h2>`);
  for (const e of sec.items) {
    html.push(`<div class="entry"><div class="head"><b>${h(e.term)}</b><span class="arrow">→</span>${h(e.cs)}</div>` +
      splitNote(e.note).map(l => `<p class="${/^\*\*Ne\*\*:/.test(l) ? 'ne' : /^Pozor:/.test(l) ? 'pozor' : ''}">${h(l)}</p>`).join('') + '</div>');
  }
}
if (rules.length) {
  html.push('<h2>Pravidla úpravy textu</h2>');
  for (const r of rules) html.push('<div class="rule">' + r.parts.map((p, i) => p.code
    ? `<pre>${esc(p.code.join('\n').trim())}</pre>`
    : `<p>${i === 0 ? `<b>${r.n}.</b> ` : ''}${h(p.text)}</p>`).join('') + '</div>');
}
const page = `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Jaiva Dharma – slovník a pravidla překladu</title>
<style>
@page { size: A4; margin: 23mm; }
body { font-family: "${FONT}", serif; font-size: 11pt; line-height: 1.4; color: #000; }
h1 { text-align: center; font-size: 18pt; margin: 0 0 14pt; }
h2 { font-size: 14pt; margin: 22pt 0 6pt; padding-bottom: 3pt; border-bottom: 1.5pt solid #000; break-after: avoid; }
h3 { font-size: 12.5pt; margin: 14pt 0 6pt; }
p { margin: 0 0 4pt; }
p.intro { text-align: justify; }
table.vzory { border-collapse: collapse; width: 100%; font-size: 10.5pt; }
table.vzory td { border: 0.5pt solid #999; padding: 3pt 6pt; vertical-align: top; }
.entry { border-top: 0.5pt solid #bbb; padding: 7pt 0 4pt; break-inside: avoid; }
.entry .head { font-size: 12pt; margin-bottom: 3pt; }
.entry .arrow { margin: 0 8pt; }
.entry p { margin-left: 14pt; }
.entry p.ne, .entry p.pozor { margin-top: 2pt; }
.rule { margin: 8pt 0 10pt; break-inside: avoid; }
.rule p { text-align: justify; margin-left: 14pt; }
pre { font-family: "Courier New", monospace; font-size: 10pt; margin: 4pt 0 6pt 28pt; padding: 5pt 8pt; border-left: 2pt solid #999; white-space: pre-wrap; }
</style></head><body>
${html.join('\n')}
</body></html>`;

const htmlPath = path.join(os.tmpdir(), base + '.html');
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(htmlPath, page);
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(path.join(OUT, base + '.docx'), buf);
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--no-pdf-header-footer',
    '--print-to-pdf=' + path.join(OUT, base + '.pdf'), 'file://' + htmlPath], { stdio: 'ignore' });
  fs.unlinkSync(htmlPath);
  console.log('DOCX:', path.join(OUT, base + '.docx'));
  console.log('PDF: ', path.join(OUT, base + '.pdf'));
  console.log(`entries: ${entries.length} (${sections.map(s => s.items.length).join(' + ')}), rules: ${rules.length}`);
});
