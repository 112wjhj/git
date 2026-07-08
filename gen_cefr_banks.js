/**
 * 生成 CEFR B1/B2/C1/C2 词库 JSON 文件
 *
 * 数据来源：
 * - Oxford 3000 CEFR 分级（A1-B2）
 * - ECDICT 词典（音标 + 中文释义 + 考试标签 + 柯林斯/Collins 星级）
 *
 * 分级策略：
 * - B1：Oxford 3000 B1 词 + Collins 3星词（排除 B2+）
 * - B2：Oxford 3000 B2 词 + Collins 3-4星词（排除 C1+）
 * - C1：Collins 4-5星 + 托福/雅思/考研标签 + Oxford 5000 级别
 * - C2：GRE 标签 + Collins 5星 + 低频高难词
 */

const fs = require('fs');
const path = require('path');

// ===== 加载数据 =====
console.log('加载 ECDICT 词典...');
const dictPath = path.join(__dirname, 'node_modules', 'ecdict', 'data', 'dict.json');
const dict = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
console.log(`  词典总词数: ${dict.length.toLocaleString()}`);

// Oxford 3000 CEFR 分级（从下载的数据）
const oxfordPath = path.join(__dirname, 'oxford_cefr.json');
const oxford = JSON.parse(fs.readFileSync(oxfordPath, 'utf8'));
console.log('Oxford 3000 CEFR 分级:');
for (const [lvl, words] of Object.entries(oxford)) {
  console.log(`  ${lvl}: ${words.length} 词`);
}

// ===== 索引 dict（按小写词条） =====
console.log('构建词典索引...');
const dictByWord = new Map(); // lowercase → entry
const taggedEntries = [];     // 有考试标签的条目

for (const entry of dict) {
  if (!entry.word) continue;
  const lower = entry.word.toLowerCase();
  // 跳过含空格、数字、特殊符号的词条
  if (/[^a-z'-]/.test(lower) || lower.length < 2) continue;
  // 跳过纯缩写
  if (lower.length <= 2 && lower !== lower.toLowerCase()) continue;

  if (!dictByWord.has(lower)) {
    dictByWord.set(lower, entry);
  }

  if (entry.tag) {
    taggedEntries.push(entry);
  }
}
console.log(`  有效词条: ${dictByWord.size.toLocaleString()}`);
console.log(`  有考试标签: ${taggedEntries.length.toLocaleString()}`);

// ===== 分析标签分布 =====
const tagCounts = {};
const tagCombos = {};
for (const e of taggedEntries) {
  const tags = e.tag.split(' ').filter(Boolean).sort();
  for (const t of tags) {
    tagCounts[t] = (tagCounts[t] || 0) + 1;
  }
  const combo = tags.join('+');
  tagCombos[combo] = (tagCombos[combo] || 0) + 1;
}
console.log('\n标签分布:');
for (const [t, c] of Object.entries(tagCounts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${t}: ${c}`);
}

// ===== 构建 Oxford 词集 =====
const oxfordSets = {};
for (const [lvl, words] of Object.entries(oxford)) {
  oxfordSets[lvl] = new Set(words.map(w => w.toLowerCase()));
}

// ===== 分类函数 =====
function hasTag(entry, tag) {
  return entry.tag && entry.tag.split(' ').includes(tag);
}

function getTagCount(entry) {
  return entry.tag ? entry.tag.split(' ').filter(Boolean).length : 0;
}

// Collins 星级（1-5 星，越高越难）
function getCollins(entry) {
  return entry.collins ? parseInt(entry.collins) : 0;
}

// Oxford 标志
function isOxford(entry) {
  return entry.oxford && entry.oxford !== '0';
}

// ===== CEFR 分级逻辑 =====
console.log('\n===== CEFR 分级 =====');

// 构建已选词集（避免重复）
const usedWords = new Set();

// B1: Oxford B1 核心词 + 考试词中属于 B1 级别的
const b1Set = new Set();
// 1) Oxford B1 词
for (const w of oxfordSets['B1'] || []) {
  b1Set.add(w);
}
// 2) Oxford A2 中较高频的（过渡词）
// 3) 考试词：gk + cet4 但排除 cet6/ky/toefl/ielts/gre
for (const e of taggedEntries) {
  const w = e.word.toLowerCase();
  if (b1Set.has(w)) continue;
  if (usedWords.has(w)) continue;
  // 只标 gk 或 cet4，不含更高等级标签
  const tags = e.tag.split(' ').filter(Boolean);
  const highTags = tags.filter(t => ['cet6', 'ky', 'toefl', 'ielts', 'gre'].includes(t));
  const b1Tags = tags.filter(t => ['gk', 'cet4'].includes(t));
  if (b1Tags.length > 0 && highTags.length === 0 && getCollins(e) <= 2) {
    b1Set.add(w);
  }
}
console.log(`B1 候选: ${b1Set.size} 词`);

// B2: Oxford B2 核心词 + 考试词中属于 B2 级别的
const b2Set = new Set();
for (const w of oxfordSets['B2'] || []) {
  if (!b1Set.has(w)) b2Set.add(w);
}
for (const e of taggedEntries) {
  const w = e.word.toLowerCase();
  if (b1Set.has(w) || b2Set.has(w)) continue;
  if (usedWords.has(w)) continue;
  const tags = e.tag.split(' ').filter(Boolean);
  const hasB2Tag = tags.includes('cet6') && !tags.includes('gre');
  const hasCollins34 = getCollins(e) >= 3 && getCollins(e) <= 4 && !tags.includes('gre');
  if ((hasB2Tag || hasCollins34) && !tags.includes('gre')) {
    b2Set.add(w);
  }
}
console.log(`B2 候选: ${b2Set.size} 词`);

// C1: 考研/托福/雅思 高难词
const c1Set = new Set();
for (const e of taggedEntries) {
  const w = e.word.toLowerCase();
  if (b1Set.has(w) || b2Set.has(w)) continue;
  if (usedWords.has(w)) continue;
  const tags = e.tag.split(' ').filter(Boolean);
  const hasC1Tag = tags.some(t => ['ky', 'toefl', 'ielts'].includes(t)) && !tags.includes('gre');
  const collins45 = getCollins(e) >= 4 && !tags.includes('gre');
  if (hasC1Tag || collins45) {
    c1Set.add(w);
  }
}
console.log(`C1 候选: ${c1Set.size} 词`);

// C2: GRE + 最高难度
const c2Set = new Set();
for (const e of taggedEntries) {
  const w = e.word.toLowerCase();
  if (b1Set.has(w) || b2Set.has(w) || c1Set.has(w)) continue;
  if (usedWords.has(w)) continue;
  const tags = e.tag.split(' ').filter(Boolean);
  if (tags.includes('gre') || getCollins(e) >= 5) {
    c2Set.add(w);
  }
}
console.log(`C2 候选: ${c2Set.size} 词`);

// ===== 去重检查 =====
let overlap = 0;
for (const s of [b1Set, b2Set, c1Set, c2Set]) {
  for (const w of s) {
    if (usedWords.has(w)) overlap++;
    usedWords.add(w);
  }
}
console.log(`\n重叠词: ${overlap}`);
console.log(`总计: ${usedWords.size} 词`);

// ===== 生成词库 JSON =====
function buildBank(name, wordSet, idPrefix) {
  const words = [];
  let idx = 1;
  for (const w of wordSet) {
    const entry = dictByWord.get(w.toLowerCase());
    if (!entry) continue;

    // 清理释义：取中文部分，处理 \n
    let meaning = '';
    if (entry.translation) {
      meaning = entry.translation
        .replace(/\\n/g, '；')
        .replace(/\\r\\n/g, '；')
        .replace(/\n/g, '；')
        .replace(/；；/g, '；')
        .replace(/；$/, '')
        .trim();
    }
    if (!meaning && entry.definition) {
      meaning = entry.definition.replace(/\\n/g, '；').trim();
    }
    if (!meaning) continue;

    // 截取前 120 字符作为简短释义
    if (meaning.length > 120) {
      const semiIdx = meaning.lastIndexOf('；', 120);
      if (semiIdx > 60) {
        meaning = meaning.substring(0, semiIdx);
      } else {
        meaning = meaning.substring(0, 120);
      }
    }

    const id = `${idPrefix}_${String(idx).padStart(4, '0')}`;

    words.push({
      id,
      word: entry.word,
      phonetic: entry.phonetic || '',
      meaning,
    });

    idx++;
  }

  console.log(`  ${name}: ${words.length} 词 (原始候选 ${wordSet.size})`);
  return { name, words };
}

console.log('\n===== 生成词库 =====');
const banks = [
  { name: 'B1核心词', set: b1Set, prefix: 'b1' },
  { name: 'B2核心词', set: b2Set, prefix: 'b2' },
  { name: 'C1核心词', set: c1Set, prefix: 'c1' },
  { name: 'C2核心词', set: c2Set, prefix: 'c2' },
];

for (const { name, set, prefix } of banks) {
  const bank = buildBank(name, set, prefix);
  const outPath = path.join(__dirname, 'cloudBanks', `${prefix}.json`);
  fs.writeFileSync(outPath, JSON.stringify(bank, null, 2));
  console.log(`  → 保存: ${outPath}`);
}

// 也保存到 cloudfunctions/initBanks/banks/
const cfPath = path.join(__dirname, 'cloudfunctions', 'initBanks', 'banks');
if (!fs.existsSync(cfPath)) fs.mkdirSync(cfPath, { recursive: true });
for (const { set, prefix } of banks) {
  // 读取刚写的文件
  const srcPath = path.join(__dirname, 'cloudBanks', `${prefix}.json`);
  const dstPath = path.join(cfPath, `${prefix}.json`);
  fs.copyFileSync(srcPath, dstPath);
  console.log(`  → 复制到: ${dstPath}`);
}

console.log('\n✅ CEFR 词库生成完成！');
