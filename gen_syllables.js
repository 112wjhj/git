/**
 * 自然拼读 · 音节划分预处理脚本
 * 读取 cloudBanks/*.json 所有词库，为每个单词计算音节划分，回写 JSON
 *
 * 用法：node gen_syllables.js
 *
 * 规则基于英语自然拼读法（Phonics），准确率约 85-92%
 * 通过修正词表（FIXUP）对有问题的单词进行人工修正
 */

const fs = require('fs');
const path = require('path');

const BANKS_DIR = path.join(__dirname, 'cloudBanks');

// ===== 修正词表：规则划分不准时手动指定 =====
const FIXUP = {
  // 常见的规则划分有问题的词
  'beautiful': 'beau-ti-ful',
  'interesting': 'in-ter-es-ting',  // 正常 3 音节, 口语常读 4
  'comfortable': 'com-for-ta-ble',
  'vegetable': 'veg-e-ta-ble',
  'chocolate': 'choc-o-late',
  'different': 'dif-fer-ent',
  'several': 'sev-er-al',
  'general': 'gen-er-al',
  'temperature': 'tem-per-a-ture',
  'dictionary': 'dic-tion-ar-y',
  'especially': 'es-pe-cial-ly',
  'probably': 'prob-a-bly',
  'actually': 'ac-tu-al-ly',
  'basically': 'ba-si-cal-ly',
  'definitely': 'def-i-nite-ly',
  'environment': 'en-vi-ron-ment',
  'government': 'gov-ern-ment',
  'individual': 'in-di-vid-u-al',
  'information': 'in-for-ma-tion',
  'international': 'in-ter-na-tion-al',
  'opportunity': 'op-por-tu-ni-ty',
  'university': 'u-ni-ver-si-ty',
  'experience': 'ex-per-i-ence',
  'particular': 'par-tic-u-lar',
  'immediately': 'im-me-di-ate-ly',
  'necessary': 'nec-es-sar-y',
  'delicious': 'de-li-cious',
  'suspicious': 'sus-pi-cious',
  'efficient': 'ef-fi-cient',
  'sufficient': 'suf-fi-cient',
  'ancient': 'an-cient',
  'impatient': 'im-pa-tient',
  'convenient': 'con-ven-ient',
  'ingredient': 'in-gre-di-ent',
  'audience': 'au-di-ence',
  'experience': 'ex-per-i-ence',
  'science': 'sci-ence',
  'society': 'so-ci-e-ty',
  'variety': 'va-ri-e-ty',
  'quiet': 'qui-et',
  'diet': 'di-et',
  'computer': 'com-pu-ter',
  'abandon': 'a-ban-don',
  'acknowledge': 'ac-knowl-edge',
  'acquaintance': 'ac-quain-tance',
  'extraordinary': 'ex-tra-or-di-na-ry',
  'restaurant': 'res-tau-rant',
  'favourite': 'fa-vour-ite',
  'favorite': 'fa-vor-ite',
  'Wednesday': 'Wed-nes-day',
  'February': 'Feb-ru-ar-y',
  'library': 'li-brar-y',
  'secretary': 'sec-re-tar-y',
  'medicine': 'med-i-cine',
  'business': 'busi-ness',
  'marriage': 'mar-riage',
  'carriage': 'car-riage',
  'language': 'lan-guage',
  'courage': 'cour-age',
  'knowledge': 'knowl-edge',
  'advantage': 'ad-van-tage',
  'average': 'av-er-age',
  'college': 'col-lege',
  'privilege': 'priv-i-lege',
  'challenge': 'chal-lenge',
  'strange': 'strange',
  'arrange': 'ar-range',
  'change': 'change',
  'stranger': 'stran-ger',
  'danger': 'dan-ger',
  'manager': 'man-ag-er',
  'teenager': 'teen-ag-er',
  'passenger': 'pas-sen-ger',
  'messenger': 'mes-sen-ger',
};

// ===== 元音字母 =====
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);
const STRONG_VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

/**
 * 判断字符是否为元音字母
 */
function isVowel(ch) {
  return VOWELS.has(ch.toLowerCase());
}

/**
 * 判断字符是否为强元音（a, e, i, o, u）
 */
function isStrongVowel(ch) {
  return STRONG_VOWELS.has(ch.toLowerCase());
}

/**
 * 音节划分主函数
 * 返回用 - 分隔的音节，如 "ba-na-na"
 */
function splitSyllables(word) {
  if (!word || word.length <= 1) return word;

  const w = word.toLowerCase();

  // ===== 1. 修正词表优先 =====
  if (FIXUP[w]) return FIXUP[w];

  // ===== 2. 处理连字符单词（形如 "well-known"） =====
  if (word.includes('-')) {
    return word.split('-').map(part => splitSyllables(part)).join('-');
  }

  // ===== 3. 音节划分 =====
  const syllables = [];
  let start = 0;
  let i = 0;
  const len = w.length;

  while (i < len) {
    // 寻找下一个元音字母组
    let vowelEnd = findVowelGroup(w, i);
    if (vowelEnd === -1) {
      // 没有元音了，剩余辅音追加到上一个音节
      if (syllables.length > 0) {
        syllables[syllables.length - 1] += w.substring(i);
      } else {
        syllables.push(w.substring(i));
      }
      break;
    }

    // 元音组结束位置（下一个辅音开始）
    const afterVowel = vowelEnd + 1;

    // 寻找元音组后的辅音组
    let consEnd = afterVowel;
    while (consEnd < len && !isVowel(w[consEnd])) {
      consEnd++;
    }

    const consLen = consEnd - afterVowel;

    // 最后一个元音组：把剩余全部加入
    if (vowelEnd >= len - 1 || (consEnd >= len - 1 && !isVowel(w[consEnd] || ''))) {
      syllables.push(w.substring(start));
      break;
    }

    // 如果后面还有元音组，需要找分割点
    const nextVowelStart = consEnd;
    const nextVowelEnd = findVowelGroup(w, nextVowelStart);
    if (nextVowelEnd === -1) {
      syllables.push(w.substring(start));
      break;
    }

    // 根据辅音数量决定分割点
    let splitPoint;
    if (consLen === 0) {
      // VV 连读：两个元音组相邻（如 "poem" → "po-em"）
      splitPoint = afterVowel;
    } else if (consLen === 1) {
      // VCV：辅音通常归后半（如 "ba-nana"）
      splitPoint = afterVowel;
    } else if (consLen >= 2) {
      // VCCV：从辅音中间断开
      // 特殊辅音丛保持在一起（bl, br, cl, cr, dr, fl, fr, gl, gr, pl, pr, sc, sk, sl, sm, sn, sp, st, sw, tr, tw, ch, sh, th, wh, ph, gh, qu, ng）
      const pair = w.substring(afterVowel, afterVowel + 2).toLowerCase();
      const blends = new Set([
        'bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr',
        'sc', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tr', 'tw',
        'ch', 'sh', 'th', 'wh', 'ph', 'gh', 'qu', 'ng', 'ck', 'nk', 'nt',
        'nd', 'ld', 'lt', 'mp', 'mb', 'lk', 'lm', 'lp', 'rd', 'rk', 'rl',
      ]);
      if (consLen === 2 && blends.has(pair)) {
        // 辅音丛作为整体归后半
        splitPoint = afterVowel;
      } else if (consLen === 2) {
        // 两个辅音各分一个
        splitPoint = afterVowel + 1;
      } else if (consLen === 3) {
        // 三个辅音：前一个归前面，后两个归后面（处理 scr, spl, spr, str, tch 等）
        splitPoint = afterVowel + 1;
      } else {
        // 四个及以上辅音：均分
        splitPoint = afterVowel + Math.floor(consLen / 2);
      }
    } else {
      splitPoint = afterVowel;
    }

    // 确保分割点在合理范围内
    if (splitPoint <= start) splitPoint = start + 1;
    if (splitPoint >= len) splitPoint = len - 1;

    syllables.push(w.substring(start, splitPoint));
    start = splitPoint;
    i = splitPoint;
  }

  // ===== 4. 后处理：末尾不发音 e =====
  postProcess(syllables);

  return syllables.join('-');
}

/**
 * 寻找从 pos 开始的第一个元音字母组
 * 返回元音组最后一个字符的索引，找不到返回 -1
 */
function findVowelGroup(w, pos) {
  const len = w.length;
  for (let i = pos; i < len; i++) {
    if (isVowel(w[i])) {
      // 找到元音组的结束位置
      let j = i;
      while (j + 1 < len && isVowel(w[j + 1]) && !isDiphthongEnd(w, j + 1)) {
        j++;
      }
      return j;
    }
  }
  return -1;
}

/**
 * 判断双元音组合是否应该拆开
 * 如 "ie" 在 "quiet" 中拆为 "u-i-e"，在 "piece" 中保持 "ie"
 */
function isDiphthongEnd(w, pos) {
  // 常见的不可分割双元音：ai, ay, ea, ee, ei, ey, ie, oa, oe, oi, oy, oo, ou, ow, ue, ui, uy
  if (pos < 1) return false;
  const pair = w.substring(pos - 1, pos + 1).toLowerCase();
  const nonSplittable = new Set([
    'ai', 'ay', 'ea', 'ee', 'ei', 'ey', 'ie', 'oa', 'oe',
    'oi', 'oy', 'oo', 'ou', 'ow', 'ue', 'ui', 'uy', 'au', 'aw'
  ]);
  return nonSplittable.has(pair);
}

/**
 * 后处理：处理末尾不发音 e 和音节合并
 */
function postProcess(syllables) {
  // 检查最后一个音节是否以 e 结尾且前面是辅音（不发音 e）
  const last = syllables[syllables.length - 1];
  if (last && last.length > 2 && last.endsWith('e') && last !== 'the') {
    const beforeE = last[last.length - 2];
    if (!isVowel(beforeE) && isVowel(last[last.length - 3])) {
      // CVCE 模式：不发音的 e 应该归入前一个音节
      // 保持 e 在末尾但视觉上不拆分
      // 无需修改，已经正确
    }
  }

  // 合并过短的音节（少于2个字符的非首尾音节，与相邻音节合并）
  for (let i = 1; i < syllables.length - 1; i++) {
    if (syllables[i].length === 1) {
      // 单字符音节合并到前面或后面
      syllables[i - 1] += syllables[i];
      syllables.splice(i, 1);
      i--;
    }
  }
}

// ===== 主流程 =====
function processAllBanks() {
  if (!fs.existsSync(BANKS_DIR)) {
    console.error('[gen_syllables] cloudBanks 目录不存在:', BANKS_DIR);
    process.exit(1);
  }

  const files = fs.readdirSync(BANKS_DIR).filter(f => f.endsWith('.json') && !f.startsWith('_'));
  console.log(`[gen_syllables] 找到 ${files.length} 个词库文件`);

  let totalWords = 0;
  let totalUpdated = 0;

  for (const file of files) {
    const filePath = path.join(BANKS_DIR, file);
    console.log(`\n[gen_syllables] 处理: ${file}...`);

    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const bank = JSON.parse(raw);

      if (!bank.words || !Array.isArray(bank.words)) {
        console.warn(`  ⚠ 格式异常，跳过`);
        continue;
      }

      let updated = 0;
      for (const entry of bank.words) {
        if (!entry.word || typeof entry.word !== 'string') continue;

        const word = entry.word;
        // 跳过已有 syllables 字段的（除非为空）
        if (entry.syllables && entry.syllables.trim() !== '') continue;

        const result = splitSyllables(word);
        if (result && result !== word) {
          entry.syllables = result;
          updated++;
        }
      }

      if (updated > 0) {
        fs.writeFileSync(filePath, JSON.stringify(bank), 'utf-8');
        console.log(`  ✅ 更新 ${updated}/${bank.words.length} 个单词`);
      } else {
        console.log(`  ✓ 无需更新 (0/${bank.words.length})`);
      }

      totalWords += bank.words.length;
      totalUpdated += updated;
    } catch (e) {
      console.error(`  ❌ 处理失败:`, e.message);
    }
  }

  console.log(`\n[gen_syllables] ========== 词库处理完成 ==========`);
  console.log(`  总词数: ${totalWords}`);
  console.log(`  已划分音节: ${totalUpdated}`);
  console.log(`  跳过: ${totalWords - totalUpdated}`);

  // 同步到云函数上传目录
  const cloudBanksDir = path.join(__dirname, 'cloudfunctions', 'initBanks', 'banks');
  if (fs.existsSync(cloudBanksDir)) {
    console.log(`\n[gen_syllables] 同步到云函数目录...`);
    for (const file of files) {
      const src = path.join(BANKS_DIR, file);
      const dst = path.join(cloudBanksDir, file);
      try {
        fs.copyFileSync(src, dst);
        console.log(`  ✅ ${file}`);
      } catch (e) {
        console.error(`  ❌ ${file}:`, e.message);
      }
    }
    // 同步 _index.json
    const indexSrc = path.join(BANKS_DIR, '_index.json');
    const indexDst = path.join(cloudBanksDir, '_index.json');
    try {
      fs.copyFileSync(indexSrc, indexDst);
      console.log(`  ✅ _index.json`);
    } catch (e) {
      console.error(`  ❌ _index.json:`, e.message);
    }
    console.log(`\n[gen_syllables] ========== 全部完成 ==========`);
  }
}

// ===== 测试模式 =====
function test() {
  const testWords = [
    'banana', 'computer', 'beautiful', 'interesting', 'different',
    'immediately', 'democracy', 'comprehensive', 'extraordinary',
    'government', 'information', 'environment', 'experience',
    'apple', 'cat', 'dog', 'hello', 'world', 'study', 'student',
    'quiet', 'science', 'chocolate', 'vegetable', 'comfortable',
    'abandon', 'ability', 'accommodate', 'acknowledge', 'acquaintance',
    'concentrate', 'constitution', 'celebrate', 'butterfly', 'spaghetti',
    'rhythm', 'psychology', 'philosophy', 'onomatopoeia',
    'well-known', 'up-to-date', 'mother-in-law',
  ];

  console.log('====== 音节划分测试 ======\n');
  for (const w of testWords) {
    const s = splitSyllables(w);
    const count = s.split('-').length;
    console.log(`  ${w.padEnd(20)} → ${s}  (${count} 音节)`);
  }
  console.log('\n=========================\n');
}

// ===== 入口 =====
const args = process.argv.slice(2);

if (args.includes('--test') || args.includes('-t')) {
  test();
} else if (args.includes('--help') || args.includes('-h')) {
  console.log('用法:');
  console.log('  node gen_syllables.js           处理所有词库，添加 syllables 字段');
  console.log('  node gen_syllables.js --test    测试音节划分效果');
} else {
  test();
  processAllBanks();
}
