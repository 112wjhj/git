/**
 * 考频标签生成脚本
 *
 * 数据源：skywind3000/ECDICT (ecdict.csv)
 * 给所有词库的每个单词增加 frq 字段：1=高频 2=中频 3=低频 0=未标注
 *
 * 算法：混合分位
 *   score = 0.6 × 全局百分位（BNC rank / 10万）+ 0.4 × 词库内百分位
 *   score ≤ 0.33 → 高频
 *   0.33 < score ≤ 0.70 → 中频
 *   score > 0.70 → 低频
 *   查不到频次 → 未标注
 *
 * 用法：
 *   node gen_freq_tags.js              — 使用已有 _ecdict.csv 生成
 *   node gen_freq_tags.js --download   — 先下载 CSV，再生成
 *   node gen_freq_tags.js --help       — 查看帮助
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');
const EC_PATH = path.join(__dirname, '_ecdict.csv');

// ECDICT 下载源（按顺序尝试，第一个成功即用）
const EC_URLS = [
  'https://github.com/skywind3000/ECDICT/releases/download/1.0.28/ecdict.csv',
  'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
];

// BNC 排名上限（超过此值视为罕见）
const GLOBAL_MAX = 100000;

// ===== 下载 ECDICT CSV =====
function downloadEC() {
  return new Promise(async (resolve, reject) => {
    console.log('下载 ecdict.csv ...');

    for (let i = 0; i < EC_URLS.length; i++) {
      const url = EC_URLS[i];
      console.log('尝试源 ' + (i + 1) + '/' + EC_URLS.length + ': ' + url);
      try {
        const sizeMB = await downloadFrom(url);
        console.log('\n  ✅ 下载成功（来源 ' + (i + 1) + '，' + sizeMB + 'MB）\n');
        resolve();
        return;
      } catch (e) {
        console.warn('  ❌ 失败: ' + e.message);
      }
    }
    reject(new Error('所有下载源均失败，请手动下载 ecdict.csv 到 ' + EC_PATH));
  });
}

function downloadFrom(url) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(EC_PATH);
    let downloaded = 0;
    let lastLog = 0;

    const doGet = function(u, depth) {
      if (depth > 5) { reject(new Error('重定向次数过多')); return; }
      https.get(u, function(res) {
        if (res.statusCode === 301 || res.statusCode === 302) {
          res.resume();
          doGet(res.headers.location, depth + 1);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error('HTTP ' + res.statusCode));
          return;
        }

        const total = parseInt(res.headers['content-length'] || '0', 10);
        res.on('data', function(chunk) {
          downloaded += chunk.length;
          if (Date.now() - lastLog > 2000) {
            lastLog = Date.now();
            const pct = total > 0 ? (downloaded / total * 100).toFixed(0) : '?';
            const mb = (downloaded / 1024 / 1024).toFixed(1);
            process.stdout.write('\r  下载中... ' + mb + 'MB' + (total > 0 ? ' (' + pct + '%)' : ''));
          }
        });

        res.pipe(file);
        file.on('finish', function() {
          file.close();
          const sizeMB = (fs.statSync(EC_PATH).size / 1024 / 1024).toFixed(1);
          resolve(sizeMB);
        });
        file.on('error', reject);
      }).on('error', reject);
    };
    doGet(url, 0);
  });
}

// ===== 内置 CSV 解析器（不依赖外部包）=====
// 支持引号内逗号、双引号转义（""）、跨行字段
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
        if (content[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
        i++;
      } else if (ch === ',') {
        current.push(field);
        field = '';
        i++;
      } else if (ch === '\n') {
        current.push(field);
        field = '';
        rows.push(current);
        current = [];
        i++;
      } else if (ch === '\r') {
        // 跳过 \r，让 \n 处理换行
        i++;
      } else {
        field += ch;
        i++;
      }
    }
  }
  // 处理最后一个字段
  if (field || current.length > 0) {
    current.push(field);
    rows.push(current);
  }

  // 第一行是表头，转成对象数组
  if (rows.length === 0) return [];
  const header = rows[0];
  const result = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 1 && row[0] === '') continue;  // 跳过空行
    const obj = {};
    for (let c = 0; c < header.length && c < row.length; c++) {
      obj[header[c]] = row[c];
    }
    result.push(obj);
  }
  return result;
}

// ===== 加载 ECDICT =====
function loadECDICT() {
  console.log('加载 ECDICT（首次可能需 10-20 秒）...');
  const raw = fs.readFileSync(EC_PATH, 'utf8');

  const records = parseCSV(raw);
  console.log('  CSV 解析完成: ' + records.length.toLocaleString() + ' 条记录');

  const freqMap = new Map();   // word(lowercase) → { pct, rank }
  const lemmaMap = new Map();  // 变形(lowercase) → 词根(lowercase)
  let validCount = 0;
  const allRanks = [];  // 收集所有 rank 用于计算百分位

  // 第一遍：收集所有有频次的词和 rank
  for (const r of records) {
    const word = (r.word || '').toLowerCase().trim();
    if (!word) continue;

    const bnc = r.bnc ? parseInt(r.bnc, 10) : 0;
    const frq = r.frq ? parseInt(r.frq, 10) : 0;
    const rank = bnc || frq || 0;
    if (rank > 0 && !freqMap.has(word)) {
      const collins = r.collins ? parseInt(r.collins, 10) : 0;
      const oxford = r.oxford ? parseInt(r.oxford, 10) : 0;
      const tagStr = r.tag || '';
      const tagCount = tagStr ? tagStr.split(' ').filter(Boolean).length : 0;
      freqMap.set(word, { rank: rank, collins: collins, oxford: oxford, tagCount: tagCount });
      allRanks.push(rank);
      validCount++;
    }
  }

  // 计算百分位：把所有 rank 排序，每个 rank 对应一个百分位（0-1，越小越常用）
  allRanks.sort(function(a, b) { return a - b; });
  const rankToPct = new Map();
  for (let i = 0; i < allRanks.length; i++) {
    if (!rankToPct.has(allRanks[i])) {
      rankToPct.set(allRanks[i], allRanks.length > 1 ? i / (allRanks.length - 1) : 0);
    }
  }

  // 把百分位写回 freqMap
  for (const entry of freqMap) {
    const word = entry[0];
    const val = entry[1];
    val.pct = rankToPct.get(val.rank) || 1;
  }

  // 第二遍：解析 exchange 字段，建立变形→词根映射
  for (const r of records) {
    const word = (r.word || '').toLowerCase().trim();
    if (!word) continue;
    const ex = r.exchange || '';
    if (ex) {
      const parts = ex.split('/');
      for (const part of parts) {
        const colonIdx = part.indexOf(':');
        if (colonIdx < 0) continue;
        const type = part.substring(0, colonIdx);
        const form = part.substring(colonIdx + 1).toLowerCase().trim();
        if (form && type !== '0' && !lemmaMap.has(form)) {
          lemmaMap.set(form, word);
        }
      }
    }
  }

  console.log('  ECDICT 词条: ' + records.length.toLocaleString());
  console.log('  有频次词条: ' + validCount.toLocaleString());
  console.log('  变形映射: ' + lemmaMap.size.toLocaleString() + '\n');

  return { freqMap: freqMap, lemmaMap: lemmaMap };
}

// ===== 词形归一化规则（用字符串后缀匹配，避免正则字面量解析问题）=====
// 返回所有可能的词根候选列表
function getLemmaCandidates(w) {
  const candidates = [w];
  if (w.length <= 3) return candidates;

  // 按规则优先级处理（长的后缀先匹配）
  if (w.endsWith('ies') && w.length > 3) {
    candidates.push(w.slice(0, -3) + 'y');  // studies -> study
  }
  if (w.endsWith('ied') && w.length > 3) {
    candidates.push(w.slice(0, -3) + 'y');  // studied -> study
  }
  if (w.endsWith('ying') && w.length > 4) {
    candidates.push(w.slice(0, -4) + 'ie');  // dying -> die
  }
  if (w.endsWith('ing') && w.length > 3) {
    candidates.push(w.slice(0, -3) + 'e');   // making -> make
    candidates.push(w.slice(0, -3));          // walking -> walk
  }
  if (w.endsWith('ed') && w.length > 2) {
    candidates.push(w.slice(0, -2) + 'e');   // liked -> like
    candidates.push(w.slice(0, -2));          // walked -> walk
  }
  if (w.endsWith('es') && w.length > 2) {
    candidates.push(w.slice(0, -2));          // boxes -> box
    candidates.push(w.slice(0, -1));          // likes -> like
  }
  if (w.endsWith('s') && w.length > 1) {
    candidates.push(w.slice(0, -1));          // cats -> cat
  }
  return candidates;
}

// ===== 查频次（三级降级）=====
function lookupFreq(word, freqMap, lemmaMap) {
  const w = word.toLowerCase().trim();

  // 一级：原形直查
  let hit = freqMap.get(w);
  if (hit) return hit;

  // 二级：exchange 反向索引
  const lemma = lemmaMap.get(w);
  if (lemma) {
    hit = freqMap.get(lemma);
    if (hit) return hit;
  }

  // 三级：简单规则化（生成候选列表，逐个尝试）
  const candidates = getLemmaCandidates(w);
  for (let i = 1; i < candidates.length; i++) {  // 跳过第一个（原词已查过）
    hit = freqMap.get(candidates[i]);
    if (hit) return hit;
  }

  return null;
}

// ===== 对单个词库打标 =====
function tagBank(words, freqMap, lemmaMap) {
  // 1. 收集所有词的频次（pct 是 ECDICT 全局百分位，越小越常用）
  const items = words.map(function(w) {
    const f = lookupFreq(w.word, freqMap, lemmaMap);
    const pct = f ? (f.pct || 1) : 1;
    return {
      word: w.word,
      pct: pct,
      has: !!f,
      collins: f ? (f.collins || 0) : 0,
      oxford: f ? (f.oxford || 0) : 0,
      tagCount: f ? (f.tagCount || 0) : 0,
    };
  });

  // 2. 全局百分位 = ECDICT 中的百分位（真正的分位数，不受绝对值影响）
  items.forEach(function(it) {
    it.globalPct = it.has ? it.pct : 1;
  });

  // 3. 词库内百分位（按 pct 升序排名，越小越常用 → 百分位越小）
  const foundItems = items.filter(function(x) { return x.has; }).sort(function(a, b) { return a.pct - b.pct; });
  const totalFound = foundItems.length;
  const rankMap = new Map();
  foundItems.forEach(function(it, i) {
    rankMap.set(it.word, totalFound > 1 ? i / (totalFound - 1) : 0);
  });
  items.forEach(function(it) {
    it.localPct = rankMap.has(it.word) ? rankMap.get(it.word) : 1;
  });

  // 4. 混合打分（越小越常用）
  // 权重：词库内百分位 0.7（决定分布），全局百分位 0.3（跨库校准）
  items.forEach(function(it) {
    it.score = 0.3 * it.globalPct + 0.7 * it.localPct;
    if (!it.has) it.frq = 0;
    else if (it.score <= 0.30) it.frq = 1;   // 高频
    else if (it.score <= 0.60) it.frq = 2;   // 中频
    else it.frq = 3;                          // 低频
  });

  // 5. 叠加修正：Collins 星级 / Oxford 核心词
  // 这些是独立于 BNC 频次的权威标注，用于修正纯频次算法的偏差
  items.forEach(function(it) {
    if (!it.has) return;
    // Collins 5 星（最常用 630 词）→ 强制高频
    if (it.collins >= 5) { it.frq = 1; return; }
    // Collins 4 星 → 至少中频
    if (it.collins >= 4 && it.frq > 2) { it.frq = 2; return; }
    // Oxford 核心词 → 至少中频
    if (it.oxford >= 1 && it.frq > 2) { it.frq = 2; return; }
  });

  return items;
}

// ===== 处理单个词库 =====
function processBank(filePath, freqMap, lemmaMap) {
  const bank = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!bank.words || !Array.isArray(bank.words)) {
    console.warn('  ⚠️  跳过 ' + path.basename(filePath) + '（无 words 数组）');
    return null;
  }

  const tagged = tagBank(bank.words, freqMap, lemmaMap);

  // 合并 frq 字段到 word 对象
  bank.words = bank.words.map(function(w, i) {
    const newW = Object.assign({}, w, { frq: tagged[i].frq });
    return newW;
  });

  // 写回（紧凑格式，保持原文件风格）
  fs.writeFileSync(filePath, JSON.stringify(bank), 'utf8');

  // 统计
  const stats = { high: 0, mid: 0, low: 0, none: 0, total: tagged.length };
  tagged.forEach(function(t) {
    if (t.frq === 1) stats.high++;
    else if (t.frq === 2) stats.mid++;
    else if (t.frq === 3) stats.low++;
    else stats.none++;
  });

  // 抽样（每档前 5 个）
  const samples = { high: [], mid: [], low: [] };
  for (const t of tagged) {
    if (t.frq === 1 && samples.high.length < 5) samples.high.push(t.word);
    else if (t.frq === 2 && samples.mid.length < 5) samples.mid.push(t.word);
    else if (t.frq === 3 && samples.low.length < 5) samples.low.push(t.word);
  }

  return { stats: stats, samples: samples, bankName: bank.name || path.basename(filePath, '.json') };
}

// ===== 主流程 =====
async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    console.log('考频标签生成脚本');
    console.log('');
    console.log('用法:');
    console.log('  node gen_freq_tags.js              使用已有 _ecdict.csv');
    console.log('  node gen_freq_tags.js --download   下载 CSV 后再生成');
    console.log('');
    console.log('产出: cloudBanks/{bankId}.json (每个 word 增加 frq 字段)');
    console.log('      frq: 1=高频 2=中频 3=低频 0=未标注');
    return;
  }

  // 下载（如果需要）
  if (args.includes('--download')) {
    try { fs.unlinkSync(EC_PATH); } catch (e) {}
    await downloadEC();
  }

  // 检查 CSV
  if (!fs.existsSync(EC_PATH)) {
    console.error('❌ 找不到 ' + EC_PATH);
    console.error('   请先运行: node gen_freq_tags.js --download');
    process.exit(1);
  }

  const sizeMB = (fs.statSync(EC_PATH).size / 1024 / 1024).toFixed(1);
  console.log('ECDICT 文件: ' + EC_PATH + ' (' + sizeMB + 'MB)\n');

  // 加载 ECDICT
  const ecData = loadECDICT();
  const freqMap = ecData.freqMap;
  const lemmaMap = ecData.lemmaMap;

  // 遍历所有词库
  const files = fs.readdirSync(BANKS_DIR)
    .filter(function(f) {
      return f.endsWith('.json')
          && !f.startsWith('_')
          && !f.includes('_examples')
          && !f.includes('.bak');
    });

  console.log('找到 ' + files.length + ' 个词库，开始打标...\n');

  const results = [];
  for (const f of files.sort()) {
    const r = processBank(path.join(BANKS_DIR, f), freqMap, lemmaMap);
    if (r) results.push(Object.assign({ file: f }, r));
  }

  // 输出统计表
  console.log('═'.repeat(90));
  console.log('考频分布统计表');
  console.log('═'.repeat(90));
  console.log(
    '词库'.padEnd(22) +
    '总数'.padStart(6) +
    '高频'.padStart(10) +
    '中频'.padStart(10) +
    '低频'.padStart(10) +
    '未标'.padStart(8)
  );
  console.log('─'.repeat(90));

  let grandTotal = 0, grandHigh = 0, grandMid = 0, grandLow = 0, grandNone = 0;
  for (const r of results) {
    const s = r.stats;
    console.log(
      r.bankName.padEnd(22) +
      String(s.total).padStart(6) +
      (s.high + '(' + (s.high/s.total*100).toFixed(0) + '%)').padStart(10) +
      (s.mid + '(' + (s.mid/s.total*100).toFixed(0) + '%)').padStart(10) +
      (s.low + '(' + (s.low/s.total*100).toFixed(0) + '%)').padStart(10) +
      String(s.none).padStart(8)
    );
    grandTotal += s.total;
    grandHigh += s.high;
    grandMid += s.mid;
    grandLow += s.low;
    grandNone += s.none;
  }

  console.log('─'.repeat(90));
  console.log(
    '合计'.padEnd(22) +
    String(grandTotal).padStart(6) +
    (grandHigh + '(' + (grandHigh/grandTotal*100).toFixed(0) + '%)').padStart(10) +
    (grandMid + '(' + (grandMid/grandTotal*100).toFixed(0) + '%)').padStart(10) +
    (grandLow + '(' + (grandLow/grandTotal*100).toFixed(0) + '%)').padStart(10) +
    String(grandNone).padStart(8)
  );

  // 输出抽样
  console.log('\n' + '═'.repeat(90));
  console.log('抽样验证（每档前 5 个词）');
  console.log('═'.repeat(90));
  for (const r of results) {
    console.log('\n【' + r.bankName + '】');
    console.log('  高频: ' + (r.samples.high.join(', ') || '无'));
    console.log('  中频: ' + (r.samples.mid.join(', ') || '无'));
    console.log('  低频: ' + (r.samples.low.join(', ') || '无'));
  }

  console.log('\n✅ 完成！');
}

main().catch(function(e) {
  console.error('❌ 错误:', e.message);
  console.error(e.stack);
  process.exit(1);
});
