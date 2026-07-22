/**
 * 考研词库词性补全脚本
 *
 * 用 ECDICT 的 translation 字段（带词性的中文释义）替换 ky.json 的纯中文 meaning。
 * 复用 gen_freq_tags.js 的 CSV 解析 + 词形归一化逻辑。
 *
 * 用法：node gen_ky_pos.js
 */
const fs = require('fs');
const path = require('path');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');
const EC_PATH = path.join(__dirname, '_ecdict.csv');
const POS_RE = /^([a-z]+\.)\s*/i;

// ===== 内置 CSV 解析器（复制自 gen_freq_tags.js）=====
function parseCSV(content) {
  const rows = [];
  let current = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = content.length;
  while (i < len) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') { field += '"'; i += 2; }
        else { inQuotes = false; i++; }
      } else { field += ch; i++; }
    } else {
      if (ch === '"') { inQuotes = true; i++; }
      else if (ch === ',') { current.push(field); field = ''; i++; }
      else if (ch === '\n') { current.push(field); field = ''; rows.push(current); current = []; i++; }
      else if (ch === '\r') { i++; }
      else { field += ch; i++; }
    }
  }
  if (field || current.length > 0) { current.push(field); rows.push(current); }
  if (rows.length === 0) return [];
  const header = rows[0];
  const result = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 1 && row[0] === '') continue;
    const obj = {};
    for (let c = 0; c < header.length && c < row.length; c++) obj[header[c]] = row[c];
    result.push(obj);
  }
  return result;
}

// ===== 词形归一化（复制自 gen_freq_tags.js）=====
function getLemmaCandidates(w) {
  const candidates = [w];
  if (w.length <= 3) return candidates;
  if (w.endsWith('ies') && w.length > 3) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ied') && w.length > 3) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ying') && w.length > 4) candidates.push(w.slice(0, -4) + 'ie');
  if (w.endsWith('ing') && w.length > 3) { candidates.push(w.slice(0, -3) + 'e'); candidates.push(w.slice(0, -3)); }
  if (w.endsWith('ed') && w.length > 2) { candidates.push(w.slice(0, -2) + 'e'); candidates.push(w.slice(0, -2)); }
  if (w.endsWith('es') && w.length > 2) { candidates.push(w.slice(0, -2)); candidates.push(w.slice(0, -1)); }
  if (w.endsWith('s') && w.length > 1) candidates.push(w.slice(0, -1));
  return candidates;
}

// ===== 加载 ECDICT，建立 translation + 变形映射 =====
function loadEC() {
  console.log('加载 ECDICT（约 10-20 秒）...');
  const raw = fs.readFileSync(EC_PATH, 'utf8');
  const records = parseCSV(raw);
  console.log('  CSV 记录: ' + records.length.toLocaleString());

  const transMap = new Map();   // word(lower) -> translation
  const lemmaMap = new Map();   // 变形(lower) -> 词根(lower)
  for (const r of records) {
    const word = (r.word || '').toLowerCase().trim();
    if (!word) continue;
    const t = (r.translation || '').trim();
    if (t && !transMap.has(word)) transMap.set(word, t);
    const ex = r.exchange || '';
    if (ex) {
      const parts = ex.split('/');
      for (const part of parts) {
        const ci = part.indexOf(':');
        if (ci < 0) continue;
        const form = part.substring(ci + 1).toLowerCase().trim();
        if (form && !lemmaMap.has(form)) lemmaMap.set(form, word);
      }
    }
  }
  console.log('  有释义词条: ' + transMap.size.toLocaleString());
  console.log('  变形映射: ' + lemmaMap.size.toLocaleString() + '\n');
  return { transMap, lemmaMap };
}

// 三级降级查释义
function lookupTrans(word, transMap, lemmaMap) {
  const w = word.toLowerCase().trim();
  let t = transMap.get(w);
  if (t) return t;
  const lemma = lemmaMap.get(w);
  if (lemma) { t = transMap.get(lemma); if (t) return t; }
  const cands = getLemmaCandidates(w);
  for (let i = 1; i < cands.length; i++) {
    t = transMap.get(cands[i]);
    if (t) return t;
  }
  return null;
}

// 规范化 translation -> meaning 格式
// ECDICT translation 用字面 \n / \r / \r\n 混合分隔多义项，且含 [计][医][化] 等领域标注段落
function normalizeTrans(t) {
  if (!t) return null;
  let s = t.trim();
  if (!s) return null;
  // 按字面 \n 或各种真实换行切分段落
  const parts = s.split(/\\n|\r\n|\r|\n/).map(function (p) { return p.trim(); }).filter(Boolean);
  // 过滤掉领域标注段落（[计] [医] [化] [经] [法] 等），考研不需要专业释义
  const filtered = parts.filter(function (p) { return !/^\[[^\]]*\]/.test(p); });
  let result = filtered.join('；');
  // 兜底：清理任何残留换行/回车/字面\n
  result = result.replace(/[\r\n]+/g, '；').replace(/\\n/g, '；');
  result = result.replace(/；+/g, '；').replace(/^；|；$/g, '');
  return result;
}

// ===== 主流程 =====
const ec = loadEC();
const fp = path.join(BANKS_DIR, 'ky.json');
const bank = JSON.parse(fs.readFileSync(fp, 'utf8'));
if (!bank.words) { console.error('ky.json 无 words'); process.exit(1); }

let replaced = 0, kept = 0, noMatch = 0;
const samples = [];

for (const w of bank.words) {
  const orig = w.meaning || '';
  const trans = lookupTrans(w.word, ec.transMap, ec.lemmaMap);
  const norm = normalizeTrans(trans);
  if (norm && POS_RE.test(norm)) {
    if (samples.length < 10) samples.push({ word: w.word, old: orig, new: norm });
    w.meaning = norm;
    replaced++;
  } else {
    kept++;
    if (!trans) noMatch++;
  }
}

fs.writeFileSync(fp, JSON.stringify(bank), 'utf8');

console.log('═'.repeat(70));
console.log('考研词库词性补全完成');
console.log('═'.repeat(70));
console.log('  总词数: ' + bank.words.length);
console.log('  已替换(ECDICT带词性): ' + replaced);
console.log('  保留原释义: ' + kept + (noMatch ? ' (其中ECDICT无匹配 ' + noMatch + ')' : ''));
console.log('  新覆盖率: ' + (replaced / bank.words.length * 100).toFixed(0) + '%');
console.log('\n抽样对比:');
for (const s of samples) {
  console.log('  ' + s.word);
  console.log('    旧: ' + s.old);
  console.log('    新: ' + s.new);
}
