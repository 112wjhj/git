/**
 * 词性覆盖率检测脚本
 * 遍历 cloudBanks 所有词库，统计 meaning 开头带词性前缀(n./v./adj.)的比例
 */
const fs = require('fs');
const path = require('path');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');

// 与 wordlist.js parseMeaning 完全一致的正则
const POS_RE = /^([a-z]+\.)\s*/i;

function hasPos(meaning) {
  if (!meaning) return false;
  return POS_RE.test(meaning.trim());
}

const files = fs.readdirSync(BANKS_DIR).filter(f =>
  f.endsWith('.json')
  && !f.startsWith('_')
  && !f.includes('_examples')
  && !f.includes('.bak')
  && f !== 'netem_full_list.json'
);

console.log('检测 ' + files.length + ' 个词库...\n');
console.log(
  '词库'.padEnd(24) +
  '总数'.padStart(8) +
  '有词性'.padStart(10) +
  '无词性'.padStart(10) +
  '覆盖率'.padStart(10)
);
console.log('─'.repeat(72));

const needFix = [];

for (const f of files.sort()) {
  const fp = path.join(BANKS_DIR, f);
  let bank;
  try {
    bank = JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch (e) {
    console.log(f + ' 解析失败: ' + e.message);
    continue;
  }
  if (!bank.words || !Array.isArray(bank.words)) {
    console.log((bank.name || f).padEnd(24) + ' (无 words 数组，跳过)');
    continue;
  }
  let total = 0, withPos = 0, noPos = 0;
  const samples = [];
  for (const w of bank.words) {
    const m = w.meaning || '';
    if (!m) continue;
    total++;
    if (hasPos(m)) {
      withPos++;
    } else {
      noPos++;
      if (samples.length < 3) samples.push(w.word + ' => ' + m);
    }
  }
  const pct = total > 0 ? (withPos / total * 100).toFixed(0) + '%' : '-';
  console.log(
    (bank.name || f).padEnd(24) +
    String(total).padStart(8) +
    String(withPos).padStart(10) +
    String(noPos).padStart(10) +
    String(pct).padStart(10)
  );
  if (samples.length > 0) {
    console.log('    无词性示例: ' + samples.join(' | '));
  }
  if (total > 0 && withPos / total < 0.5) {
    needFix.push(f);
  }
}

console.log('─'.repeat(72));
console.log('\n需要修复（覆盖率<50%）的词库: ' + (needFix.length ? needFix.join(', ') : '无'));
