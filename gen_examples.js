/**
 * 例句生成脚本
 *
 * 数据源：dyeeee/English-Chinese-Dictionary (Bing Dictionary 爬取例句)
 * 从 Common_Words.csv 提取例句，按单词匹配到所有词库
 *
 * 用法：
 *   node gen_examples.js              — 使用已有 CSV 生成例句
 *   node gen_examples.js --download   — 先下载 CSV，再生成例句
 *   node gen_examples.js --help       — 查看帮助
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');
const CSV_PATH = path.join(__dirname, '_common_words.csv');
const CSV_URL = 'https://raw.githubusercontent.com/dyeeee/English-Chinese-Dictionary/main/Common_Words.csv';
const CF_BANKS_DIR = path.join(__dirname, 'cloudfunctions', 'initBanks', 'banks');

// ===== 下载 CSV =====
function downloadCSV() {
  return new Promise((resolve, reject) => {
    console.log('下载 Common_Words.csv ...');
    console.log('来源:', CSV_URL);

    const file = fs.createWriteStream(CSV_PATH);
    let downloaded = 0;
    let lastLog = 0;

    https.get(CSV_URL, (res) => {
      if (res.statusCode === 302 || res.statusCode === 301) {
        // 跟随重定向
        https.get(res.headers.location, (res2) => {
          streamResponse(res2);
        }).on('error', reject);
        return;
      }
      streamResponse(res);
    }).on('error', reject);

    function streamResponse(res) {
      const total = parseInt(res.headers['content-length'] || '0', 10);

      res.on('data', (chunk) => {
        downloaded += chunk.length;
        if (Date.now() - lastLog > 2000) {
          lastLog = Date.now();
          const pct = total > 0 ? (downloaded / total * 100).toFixed(0) : '?';
          const mb = (downloaded / 1024 / 1024).toFixed(1);
          process.stdout.write(`\r  下载中... ${mb}MB${total > 0 ? ' (' + pct + '%)' : ''}`);
        }
      });

      res.pipe(file);

      file.on('finish', () => {
        file.close();
        const sizeMB = (fs.statSync(CSV_PATH).size / 1024 / 1024).toFixed(1);
        console.log(`\r  ✅ 下载完成: ${sizeMB}MB\n`);
        resolve();
      });

      file.on('error', reject);
    }
  });
}

// ===== 解析单个例句字段 =====
function extractFirstExample(sentencesStr) {
  if (!sentencesStr || sentencesStr === 'nullTag') return null;

  const parts = sentencesStr.split('<br>');

  for (let i = 0; i < parts.length - 1; i++) {
    const en = parts[i].trim();
    const zh = parts[i + 1].trim();

    if (!en || !zh) continue;
    if (en.length < 6 || en.length > 300) continue;
    if (zh.length < 2 || zh.length > 200) continue;
    // 跳过中文部分是纯英文的情况（翻译质量差）
    if (/^[a-zA-Z\s\d.,!?;:'"()\-\p{P}]{40,}$/u.test(zh)) continue;

    return { en: cleanSentence(en), zh: cleanSentence(zh) };
  }
  return null;
}

function cleanSentence(s) {
  // 去掉首尾空白和多余空格
  return s.replace(/\s+/g, ' ').trim();
}

// ===== 主流程 =====
async function main() {
  // 处理命令行参数
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    console.log('例句生成脚本');
    console.log('');
    console.log('用法:');
    console.log('  node gen_examples.js              使用已有 _common_words.csv');
    console.log('  node gen_examples.js --download   下载 CSV 后再生成');
    console.log('');
    console.log('产出: cloudBanks/{bankId}_examples.json (12 个文件)');
    console.log('      cloudfunctions/initBanks/banks/{bankId}_examples.json (同步副本)');
    return;
  }

  // 下载（如果需要）
  if (args.includes('--download')) {
    // 删除旧文件
    try { fs.unlinkSync(CSV_PATH); } catch (e) {}
    await downloadCSV();
  }

  // 检查 CSV 是否存在
  if (!fs.existsSync(CSV_PATH)) {
    console.error('❌ 找不到 ' + CSV_PATH);
    console.error('   请先运行: node gen_examples.js --download');
    console.error('   或手动下载: ' + CSV_URL);
    console.error('   保存到: ' + CSV_PATH);
    process.exit(1);
  }

  // ===== 1. 解析 CSV =====
  console.log('解析 CSV...');
  let raw = fs.readFileSync(CSV_PATH, 'utf8');

  // 去掉不完整最后一行
  const lastNewline = raw.lastIndexOf('\n');
  if (lastNewline > 0) raw = raw.substring(0, lastNewline);

  // 使用 csv-parse 解析（处理引号内逗号/换行）
  const { parse } = require('csv-parse/sync');
  const records = parse(raw, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    relax_quotes: true,
  });

  const exampleMap = new Map(); // lowercase word → { en, zh }
  let totalRecords = 0;
  let validExamples = 0;

  for (const r of records) {
    const word = (r.wordContent || '').toLowerCase().trim();
    if (!word || word.length < 2) continue;

    totalRecords++;
    const example = extractFirstExample(r.exampleSentences);
    if (example && !exampleMap.has(word)) {
      exampleMap.set(word, example);
      validExamples++;
    }
  }

  console.log(`  CSV 记录: ${totalRecords.toLocaleString()}`);
  console.log(`  有效例句: ${validExamples.toLocaleString()} 词\n`);

  // ===== 2. 匹配词库 =====
  const jsonFiles = fs.readdirSync(BANKS_DIR)
    .filter(f => f.endsWith('.json') && !f.startsWith('_') && !f.includes('_examples'));

  console.log(`匹配 ${jsonFiles.length} 个词库...\n`);

  const stats = [];
  let grandTotal = 0;
  let grandMatched = 0;

  for (const file of jsonFiles.sort()) {
    const bank = JSON.parse(fs.readFileSync(path.join(BANKS_DIR, file), 'utf8'));
    const words = bank.words || [];
    const bankId = file.replace('.json', '');

    const examples = {};
    let matched = 0;

    for (const w of words) {
      const ex = exampleMap.get(w.word.toLowerCase());
      if (ex) {
        examples[w.id] = `${ex.en}|${ex.zh}`;
        matched++;
      }
    }

    // 写文件
    const outPath = path.join(BANKS_DIR, `${bankId}_examples.json`);
    fs.writeFileSync(outPath, JSON.stringify(examples, null, 2));
    const sizeKB = (fs.statSync(outPath).size / 1024).toFixed(0);

    const pct = words.length > 0 ? (matched / words.length * 100).toFixed(0) : 0;
    const bar = '█'.repeat(Math.round(matched / Math.max(words.length, 1) * 20));
    console.log(`  ${bankId.padEnd(10)} ${bar} ${pct}%  (${matched}/${words.length})  ${sizeKB}KB`);

    stats.push({ bankId, total: words.length, matched });
    grandTotal += words.length;
    grandMatched += matched;
  }

  // ===== 3. 汇总 =====
  console.log(`\n${'='.repeat(50)}`);
  console.log(`总覆盖率: ${grandMatched.toLocaleString()}/${grandTotal.toLocaleString()} (${(grandMatched/grandTotal*100).toFixed(1)}%)`);

  // ===== 3.5 补充：用 ECDICT 定义填充缺失词 =====
  const ecdictPath = path.join(__dirname, 'node_modules', 'ecdict', 'data', 'dict.json');
  if (fs.existsSync(ecdictPath)) {
    console.log('\n用 ECDICT 定义补充缺失例句...');
    const dict = JSON.parse(fs.readFileSync(ecdictPath, 'utf8'));
    const dictMap = new Map();
    for (const e of dict) {
      if (e.word && e.translation && !dictMap.has(e.word.toLowerCase())) {
        dictMap.set(e.word.toLowerCase(), {
          word: e.word,
          translation: e.translation,
          definition: e.definition
        });
      }
    }
    console.log(`  ECDICT 词条: ${dictMap.size.toLocaleString()}`);

    let filledTotal = 0;
    for (const { bankId, total, matched } of stats) {
      if (matched >= total) continue;

      const examplePath = path.join(BANKS_DIR, `${bankId}_examples.json`);
      const examples = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
      const bank = JSON.parse(fs.readFileSync(path.join(BANKS_DIR, bankId + '.json'), 'utf8'));
      let filled = 0;

      for (const w of (bank.words || [])) {
        if (examples[w.id]) continue;  // 已有例句跳过

        const dictEntry = dictMap.get(w.word.toLowerCase());
        if (!dictEntry || !dictEntry.translation) continue;

        // 从释义构造上下文：英文释义 + 中文翻译
        let en = '';
        if (dictEntry.definition) {
          en = dictEntry.definition.replace(/\\n/g, '; ').replace(/\s+/g, ' ').trim();
          if (en.length > 200) en = en.substring(0, 200);
        }
        let zh = dictEntry.translation.replace(/\\n/g, '；').replace(/\s+/g, ' ').trim();
        if (zh.length > 120) zh = zh.substring(0, 120);

        if (en && zh) {
          examples[w.id] = `${en}|${zh}`;
          filled++;
        } else if (zh) {
          examples[w.id] = `${w.word}|${zh}`;
          filled++;
        }
      }

      if (filled > 0) {
        fs.writeFileSync(examplePath, JSON.stringify(examples, null, 2));
        const newPct = ((matched + filled) / total * 100).toFixed(0);
        console.log(`  ${bankId}: +${filled} 词 → ${newPct}%`);
        filledTotal += filled;
      }
    }

    // 重新同步到云函数目录
    if (fs.existsSync(CF_BANKS_DIR)) {
      const exFiles = fs.readdirSync(BANKS_DIR).filter(f => f.includes('_examples'));
      for (const f of exFiles) {
        fs.copyFileSync(path.join(BANKS_DIR, f), path.join(CF_BANKS_DIR, f));
      }
    }

    grandMatched += filledTotal;
    console.log(`\n补充后总覆盖: ${grandMatched.toLocaleString()}/${grandTotal.toLocaleString()} (${(grandMatched/grandTotal*100).toFixed(1)}%)`);
  }

  const uncovered = grandTotal - grandMatched;
  if (uncovered > 0) {
    console.log(`未覆盖: ${uncovered.toLocaleString()} 词（极罕见词或专有名词）`);
  }

  // ===== 4. 同步到云函数目录 =====
  if (fs.existsSync(CF_BANKS_DIR)) {
    console.log('\n同步到 cloudfunctions/initBanks/banks/ ...');
    const exFiles = fs.readdirSync(BANKS_DIR).filter(f => f.includes('_examples'));
    for (const f of exFiles) {
      fs.copyFileSync(path.join(BANKS_DIR, f), path.join(CF_BANKS_DIR, f));
    }
    console.log(`  ✅ 同步 ${exFiles.length} 个例句文件`);
  }

  console.log('\n✅ 完成！');
}

main().catch(e => {
  console.error('❌ 错误:', e.message);
  process.exit(1);
});
