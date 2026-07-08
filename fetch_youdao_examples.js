/**
 * 从有道词典 API 批量抓取例句
 *
 * 用法：
 *   node fetch_youdao_examples.js             默认：每秒 3 个词，可随时中断续传
 *   node fetch_youdao_examples.js --fast      每秒 5 个词（可能被限流）
 *   node fetch_youdao_examples.js --resume    只补缺（跳过已有例句的词）
 *
 * 产出：cloudBanks/{bankId}_examples.json（会逐步覆盖 ECDICT 释义）
 * 中断安全：已抓取的词会立即写入磁盘，下次运行自动跳过
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');
const CF_DIR = path.join(__dirname, 'cloudfunctions', 'initBanks', 'banks');
const PROGRESS_FILE = path.join(__dirname, '_youdao_progress.json');

// ===== 配置 =====
const args = process.argv.slice(2);
const RATE_PER_SEC = args.includes('--fast') ? 5 : 3;
const RESUME_ONLY = args.includes('--resume');
const DELAY_MS = Math.ceil(1000 / RATE_PER_SEC);

// ===== 从有道 API 获取一个词的例句 =====
function fetchOneWord(word) {
  return new Promise((resolve) => {
    const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(word)}&doctype=json`;
    const req = https.get(url, { timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const d = JSON.parse(data);
          const sents = d.blng_sents_part;
          if (sents && sents['sentence-pair'] && sents['sentence-pair'].length > 0) {
            const pair = sents['sentence-pair'][0];
            const en = (pair.sentence || '').replace(/<[^>]+>/g, '').trim();
            const zh = (pair['sentence-translation'] || '').replace(/<[^>]+>/g, '').trim();
            if (en && zh && en.length > 6 && zh.length > 1) {
              resolve({ ok: true, en, zh });
              return;
            }
          }
          resolve({ ok: false });
        } catch (e) {
          resolve({ ok: false });
        }
      });
    });
    req.on('error', () => resolve({ ok: false }));
  });
}

// ===== 主流程 =====
async function main() {
  // 1. 收集所有需要例句的词
  const bankFiles = fs.readdirSync(BANKS_DIR)
    .filter(f => f.endsWith('.json') && !f.startsWith('_') && !f.includes('_examples'));

  const allWords = [];  // { bankId, id, word }
  const seenWord = new Set();

  for (const file of bankFiles) {
    const bankId = file.replace('.json', '');
    const bank = JSON.parse(fs.readFileSync(path.join(BANKS_DIR, file), 'utf8'));

    // 加载已有例句
    let existing = {};
    const exPath = path.join(BANKS_DIR, bankId + '_examples.json');
    if (fs.existsSync(exPath)) {
      existing = JSON.parse(fs.readFileSync(exPath, 'utf8'));
    }

    for (const w of (bank.words || [])) {
      const wordKey = w.word.toLowerCase();
      if (seenWord.has(wordKey)) continue;
      seenWord.add(wordKey);

      // 跳过已有例句的（resume 模式）
      if (RESUME_ONLY && existing[w.id]) continue;

      allWords.push({ bankId, id: w.id, word: w.word });
    }
  }

  console.log(`总词数: ${allWords.length.toLocaleString()}`);
  if (allWords.length === 0) {
    console.log('✅ 全部已有例句，无需抓取');
    return;
  }

  // 2. 恢复上次进度
  let startIdx = 0;
  try {
    const p = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'));
    startIdx = p.lastIdx || 0;
    console.log(`从第 ${startIdx} 个词继续 (已跳过 ${startIdx})`);
  } catch (e) {}

  allWords.splice(0, startIdx);

  // 3. 批量抓取
  console.log(`速率: ${RATE_PER_SEC}/秒, 预计 ${Math.ceil(allWords.length / RATE_PER_SEC / 60)} 分钟\n`);

  // 例句缓存：bankId → { wordId: "en|zh" }
  const cache = {};
  for (const file of bankFiles) {
    const bankId = file.replace('.json', '');
    const exPath = path.join(BANKS_DIR, bankId + '_examples.json');
    if (fs.existsSync(exPath)) {
      cache[bankId] = JSON.parse(fs.readFileSync(exPath, 'utf8'));
    } else {
      cache[bankId] = {};
    }
  }

  let success = 0, fail = 0;
  let lastSave = Date.now();
  const startTime = Date.now();

  for (let i = 0; i < allWords.length; i++) {
    const { bankId, id, word } = allWords[i];
    const globalIdx = startIdx + i;

    // 显示进度
    if (i % 50 === 0 && i > 0) {
      const elapsed = (Date.now() - startTime) / 1000;
      const rate = (i / elapsed).toFixed(1);
      const remaining = ((allWords.length - i) / RATE_PER_SEC / 60).toFixed(0);
      process.stdout.write(`\r  ${i}/${allWords.length}  ✅${success} ❌${fail}  ${rate}/s  剩余~${remaining}min`);
    }

    const result = await fetchOneWord(word);
    if (result.ok) {
      cache[bankId][id] = `${result.en}|${result.zh}`;
      success++;
    } else {
      fail++;
    }

    // 每 200 个词保存一次，且保存进度
    if (i % 200 === 0 && i > 0) {
      for (const [bid, ex] of Object.entries(cache)) {
        fs.writeFileSync(path.join(BANKS_DIR, bid + '_examples.json'), JSON.stringify(ex, null, 2));
      }
      fs.writeFileSync(PROGRESS_FILE, JSON.stringify({ lastIdx: globalIdx + 1, updated: new Date().toISOString() }));
    }

    // 限速
    await new Promise(r => setTimeout(r, DELAY_MS));
  }

  // 4. 最终保存
  console.log('\n保存结果...');
  for (const [bid, ex] of Object.entries(cache)) {
    const exPath = path.join(BANKS_DIR, bid + '_examples.json');
    fs.writeFileSync(exPath, JSON.stringify(ex, null, 2));
    const pct = Object.keys(ex).length;
    const bank = JSON.parse(fs.readFileSync(path.join(BANKS_DIR, bid + '.json'), 'utf8'));
    console.log(`  ${bid}: ${pct}/${(bank.words||[]).length} (${(pct/(bank.words||[]).length*100).toFixed(0)}%)`);
  }
  fs.writeFileSync(PROGRESS_FILE, JSON.stringify({ lastIdx: allWords.length + startIdx, updated: new Date().toISOString() }));

  // 同步到云函数
  if (fs.existsSync(CF_DIR)) {
    for (const f of fs.readdirSync(BANKS_DIR).filter(f => f.includes('_examples'))) {
      fs.copyFileSync(path.join(BANKS_DIR, f), path.join(CF_DIR, f));
    }
  }

  const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
  console.log(`\n✅ 完成! ${elapsed} 分钟, 成功 ${success}, 失败 ${fail}`);
}

main().catch(e => console.error('❌', e.message));
