/**
 * 有道词典例句抓取脚本 v2
 * 只抓取有道 blng_sents_part 的真实例句，跳过字典定义
 * 目标词库: cet4, cet6, gaokao, ielts, ky, zhuansi
 * 
 * 用法: node fetch_youdao_examples_v2.js [库名,如cet4]
 * 全部: node fetch_youdao_examples_v2.js all
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const CLOUD_DIR = path.join(__dirname, 'cloudBanks');

const BANKS = {
  cet4: 3739,
  cet6: 2078,
  gaokao: 3668,
  ielts: 3427,
  ky: 4533,
  zhuansi: 4025,
  zhongkao: 1616,
  gaozhikao: 1610
};

const delay = ms => new Promise(r => setTimeout(r, ms));

function httpGet(url) {
  return new Promise((resolve) => {
    https.get(url, { timeout: 10000 }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { resolve(null); }
      });
    }).on('error', () => resolve(null));
  });
}

async function fetchYoudaoSentence(word) {
  const url = `https://dict.youdao.com/jsonapi?jsonversion=2&q=${encodeURIComponent(word)}`;
  const data = await httpGet(url);
  if (!data) return null;
  try {
    const sp = data?.blng_sents_part?.['sentence-pair'];
    if (!sp || !Array.isArray(sp) || sp.length === 0) return null;
    for (const s of sp) {
      const en = (s.sentence || '').trim();
      const zh = (s['sentence-translation'] || '').trim();
      if (en && zh && en.length > 5 && en.length < 200) {
        if (!/^(n\.|v\.|a\.|adv\.|prep\.|conj\.|pron\.|int\.|art\.|num\.)\s/.test(en)) {
          return { en, zh };
        }
      }
    }
  } catch { return null; }
  return null;
}

function loadWordList(bankId) {
  const wf = path.join(CLOUD_DIR, `${bankId}.json`);
  if (!fs.existsSync(wf)) {
    console.error(`[${bankId}] 找不到词库文件: ${wf}`);
    return [];
  }
  const data = JSON.parse(fs.readFileSync(wf, 'utf8'));
  // 格式: {id, name, count, words: [{id, word, phonetic, meaning}]}
  if (data.words) {
    return data.words.map(w => ({ id: w.id, word: (w.word || '').trim() }));
  }
  return [];
}

function loadExistingExamples(bankId) {
  const ef = path.join(CLOUD_DIR, `${bankId}_examples.json`);
  if (!fs.existsSync(ef)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(ef, 'utf8'));
    const examples = {};
    for (const [id, val] of Object.entries(raw)) {
      const s = String(val);
      if (s.includes('|')) {
        const parts = s.split('|');
        const en = parts[0].trim();
        if (!/^(n\.|v\.|a\.|adv\.|prep\.|conj\.|pron\.|int\.|art\.|num\.)\s/.test(en)) {
          examples[id] = s;
        }
      }
    }
    return examples;
  } catch { return {}; }
}

async function fetchBank(bankId) {
  const words = loadWordList(bankId);
  const total = words.length;
  console.log(`[${bankId}] 开始抓取, 共${total}词`);

  const existing = loadExistingExamples(bankId);
  let stats = { total, kept: Object.keys(existing).length, fetched: 0, failed: 0 };
  console.log(`[${bankId}] 已有好例句: ${stats.kept}条`);

  const todo = words.filter(w => !existing[w.id]);
  console.log(`[${bankId}] 需要抓取: ${todo.length}词`);

  if (todo.length === 0) {
    console.log(`[${bankId}] 没有需要抓取的词`);
    return;
  }

  let count = 0;
  let batch = { ...existing };

  for (const { id, word } of todo) {
    const result = await fetchYoudaoSentence(word);
    count++;

    if (result) {
      batch[id] = `${result.en}|${result.zh}`;
      stats.fetched++;
      if (stats.fetched <= 5 || count % 100 === 0) {
        console.log(`  [${bankId}] #${count}/${todo.length} OK: ${result.en.substring(0, 50)}`);
      }
    } else {
      stats.failed++;
      if (stats.failed <= 10) {
        console.log(`  [${bankId}] #${count}/${todo.length} 无例句: ${word}`);
      }
    }

    if (count % 200 === 0) {
      const ef = path.join(CLOUD_DIR, `${bankId}_examples.json`);
      fs.writeFileSync(ef, JSON.stringify(batch, null, 2), 'utf8');
      console.log(`[${bankId}] 已保存 ${Object.keys(batch).length}条`);
    }

    await delay(600 + Math.random() * 400);
  }

  const ef = path.join(CLOUD_DIR, `${bankId}_examples.json`);
  fs.writeFileSync(ef, JSON.stringify(batch, null, 2), 'utf8');
  console.log(`[${bankId}] 完成! 原有:${stats.kept}, 新抓:${stats.fetched}, 失败:${stats.failed}, 总计:${Object.keys(batch).length}条`);
}

async function main() {
  const target = process.argv[2];
  const banks = target === 'all' ? Object.keys(BANKS) : [target];

  if (!target || !banks[0]) {
    console.log('用法: node fetch_youdao_examples_v2.js [库名|cet4|cet6|gaokao|ielts|ky|zhuansi|all]');
    process.exit(1);
  }

  for (const bankId of banks) {
    if (!BANKS[bankId]) {
      console.log(`未知词库: ${bankId}`);
      continue;
    }
    await fetchBank(bankId);
    console.log(`[${bankId}] 完成，休息3秒...`);
    await delay(3000);
  }

  console.log('\n全部完成!');
}

main().catch(e => { console.error('出错:', e); process.exit(1); });
