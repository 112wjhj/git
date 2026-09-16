/**
 * ★ 生成「人教版小学英语（三年级起点）」词库
 *
 * 数据来源：DictionaryData 数据集（book.csv / relation_book_word.csv / word.csv / word_translation.csv）
 *   —— 按"人教版三年级起点"8 册教材逐册拆开的词表，是能在公开数据里找到的、最接近官方教材的版本。
 *   官方口径参考：《义务教育英语课程标准（2022 年版）》二级（小学毕业）要求学习 600~700 个单词，
 *   其附录词汇表列出 423 个基本词汇。
 *
 * 用法：
 *   1) 下载数据（约 18MB，解压后 relation 表 106MB）：
 *        mkdir _pep_tmp
 *        curl -o _pep_tmp/book.csv      https://raw.githubusercontent.com/LinXueyuanStdio/DictionaryData/master/book.csv
 *        curl -o _pep_tmp/word.csv      https://raw.githubusercontent.com/LinXueyuanStdio/DictionaryData/master/word.csv
 *        curl -o _pep_tmp/word_translation.csv https://raw.githubusercontent.com/LinXueyuanStdio/DictionaryData/master/word_translation.csv
 *        curl -o _pep_tmp/relation_book_word.zip https://raw.githubusercontent.com/LinXueyuanStdio/DictionaryData/master/relation_book_word.zip
 *        解压 relation_book_word.zip → _pep_tmp/relation_book_word.csv
 *   2) 生成：node --max-old-space-size=4096 scripts/buildPrimaryBank.js
 *
 * 产物：cloudfunctions/initBanks/banks/xiaoxue.json
 *      （首次运行会把原词库备份到同目录 xiaoxue_old_2577.json.bak）
 */
const fs = require('fs')
const path = require('path')
const readline = require('readline')

const TMP = path.join(__dirname, '..', '_pep_tmp')
const BANKS = path.join(__dirname, '..', 'cloudfunctions', 'initBanks', 'banks')

// 人教版三年级起点 8 册（book.csv 里的 bk_id），按学习顺序
const BOOKS = [
  { order: 1, grade: '三上', id: '34173cb38f07f89ddbebc2ac' },
  { order: 2, grade: '三下', id: 'c16a5320fa475530d9583c34' },
  { order: 3, grade: '四上', id: '6364d3f0f495b6ab9dcf8d3b' },
  { order: 4, grade: '四下', id: '149e9677a5989fd342ae4421' },
  { order: 5, grade: '五上', id: 'a4a042cf4fd6bfb47701cbc8' },
  { order: 6, grade: '五下', id: 'f7e6c85504ce6e82442c770f' },
  { order: 7, grade: '六上', id: 'bf8229696f7a3bb4700cfdde' },
  { order: 8, grade: '六下', id: '82161242827b703e6acf9c72' }
]

/**
 * 小学化释义：只留第一个义项组、去掉 <俚>[军] 这类标签、截断到 26 字
 * （数据集释义是词典式的，像 duck 会带 <俚>人,家伙，小学生的词条不该有这些）
 */
function cleanMeaning(raw) {
  if (!raw) return ''
  let s = String(raw).replace(/<[^>]{0,12}>/g, '').replace(/\[[^\]]{0,12}\]/g, '')
  s = s.replace(/\s+/g, ' ').trim()
  const posRe = /(?<![a-z])(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|n|v|a)\./gi
  const marks = []
  let m
  while ((m = posRe.exec(s)) !== null) {
    marks.push(m.index)
    if (marks.length === 2) break
  }
  if (marks.length >= 2) s = s.slice(0, marks[1]).trim()
  s = s.replace(/[，,；;、\s]+$/, '').trim()
  if (s.length > 26) s = s.slice(0, 26).replace(/[，,；;、\s]+$/, '') + '…'
  return s
}

/** 手工补齐的释义（数据集与项目词库都查不到的 135 个词/词组） */
function loadExtraMeanings() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'primary_extra_meanings.json'), 'utf8'))
    const map = {}
    Object.keys(j).forEach((k) => {
      if (k.charAt(0) === '_') return
      map[k.toLowerCase()] = j[k]
    })
    return map
  } catch (e) {
    console.warn('extra meanings 读取失败:', e.message)
    return {}
  }
}

/** 项目内部已清理过的词库（按优先级）——它们的释义比数据集更短更干净 */
function loadKnownMeanings() {
  const order = ['zhongkao', 'gaokao', 'gaozhikao', 'cet4', 'b1', 'b2', 'bnc3000', 'cet6']
  const map = {}
  order.forEach((id) => {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(BANKS, id + '.json'), 'utf8'))
      const arr = Array.isArray(j) ? j : (j.words || [])
      arr.forEach((w) => {
        const k = String(w.word || '').toLowerCase().trim()
        if (k && w.meaning && !map[k]) map[k] = String(w.meaning).trim()
      })
    } catch (e) { /* 缺这个库就跳过 */ }
  })
  return map
}

function readCsv(file, sep) {
  const text = fs.readFileSync(path.join(TMP, file), 'utf8')
  const lines = text.split(/\r?\n/).filter(Boolean)
  const header = lines[0].split(sep).map((h) => h.trim())
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(sep)
    const o = {}
    header.forEach((h, j) => { o[h] = (c[j] || '').trim() })
    rows.push(o)
  }
  return { header, rows }
}

/** 流式读 106MB 的关系表，只取需要的 8 册 */
function collectBookWords() {
  return new Promise((resolve) => {
    const want = {}
    BOOKS.forEach((b) => { want[b.id] = b })
    const map = {}          // wordId -> 最早出现的那一册
    const rl = readline.createInterface({
      input: fs.createReadStream(path.join(TMP, 'relation_book_word.csv')),
      crlfDelay: Infinity
    })
    let header = null
    rl.on('line', (line) => {
      if (!header) { header = line.split('>').map((h) => h.trim()); return }
      const c = line.split('>')
      const o = {}
      header.forEach((h, j) => { o[h] = (c[j] || '').trim() })
      const bk = o.bv_book_id
      const wd = o.bv_voc_id
      if (!bk || !wd) return
      const b = want[bk]
      if (!b) return
      const prev = map[wd]
      if (!prev || b.order < prev.order) map[wd] = b
    })
    rl.on('close', () => resolve(map))
  })
}

;(async function main() {
  console.log('1/4 读取关系表（106 MB，流式）…')
  const wordToBook = await collectBookWords()
  const wordIds = Object.keys(wordToBook)
  console.log('   → 8 册共关联 ' + wordIds.length + ' 个词条（含跨册重复）')

  console.log('2/4 读取单词主表…')
  const wordCsv = readCsv('word.csv', '>')
  const byId = {}
  wordCsv.rows.forEach((r) => {
    const id = r.vc_id
    if (id) byId[id] = r
  })
  console.log('   → 词表 ' + Object.keys(byId).length + ' 条（字段: ' + wordCsv.header.join(',') + '）')

  console.log('3/4 读取中文释义…')
  // 该文件是按"单词"索引的带引号 CSV： "word","translation"
  const transText = fs.readFileSync(path.join(TMP, 'word_translation.csv'), 'utf8')
  const trans = {}
  const tLines = transText.split(/\r?\n/)
  for (let i = 1; i < tLines.length; i++) {
    const line = tLines[i]
    if (!line) continue
    const m = line.match(/^"((?:[^"]|"")*)"\s*,\s*"(.*)"\s*$/)   // 兼容字段内的逗号
    if (!m) continue
    const w = m[1].replace(/""/g, '"').trim().toLowerCase()
    const zh = m[2].replace(/""/g, '"').trim()
    if (w && zh && !trans[w]) trans[w] = zh
  }
  console.log('   → 释义 ' + Object.keys(trans).length + ' 条')

  console.log('4/4 合并去重、按册排序…')
  const known = loadKnownMeanings()
  const extra = loadExtraMeanings()
  console.log('   → 项目内部可用释义 ' + Object.keys(known).length + ' 条（中考/高考/四级等已清理过的）')
  console.log('   → 手工补齐释义 ' + Object.keys(extra).length + ' 条（词组 / 教材特有词）')
  const seen = {}
  const list = []
  wordIds
    .map((id) => ({ id, book: wordToBook[id], w: byId[id] }))
    .filter((x) => x.w && x.w.vc_vocabulary)
    .sort((a, b) => (a.book.order - b.book.order) || a.w.vc_vocabulary.localeCompare(b.w.vc_vocabulary))
    .forEach((x) => {
      const key = String(x.w.vc_vocabulary).toLowerCase().trim()
      if (!key || seen[key]) return
      seen[key] = 1
      list.push({
        id: 'xx_' + String(list.length + 1).padStart(4, '0'),
        word: x.w.vc_vocabulary,
        phonetic: (x.w.vc_phonetic_uk || x.w.vc_phonetic_us || '').replace(/^\[|\]$/g, ''),
        // ★ 释义优先级：手工补齐（词组/教材特有）> 项目内已清理的短释义 > 数据集释义（小学化裁剪）
        meaning: extra[key] || known[key] || cleanMeaning(trans[key]) || '',
        grade: x.book.grade
      })
    })

  const withMeaning = list.filter((w) => w.meaning).length
  const byGrade = {}
  list.forEach((w) => { byGrade[w.grade] = (byGrade[w.grade] || 0) + 1 })

  console.log('\n===== 结果 =====')
  console.log('去重后总词数:', list.length)
  console.log('有中文释义:', withMeaning, '(' + Math.round(withMeaning / list.length * 100) + '%)')
  console.log('按册:', Object.keys(byGrade).map((g) => g + ' ' + byGrade[g]).join(' · '))
  console.log('前 12 个:', list.slice(0, 12).map((w) => w.word + '(' + w.meaning + ')').join(' '))
  console.log('最后 6 个:', list.slice(-6).map((w) => w.word).join(' '))
  const long = list.filter((w) => w.word.replace(/[^a-zA-Z]/g, '').length >= 10)
  console.log('超长词(≥10字母，通常超出小学范围):', long.length, long.slice(0, 10).map((w) => w.word).join(', '))

  fs.writeFileSync(path.join(TMP, 'xiaoxue_built.json'), JSON.stringify(list, null, 1), 'utf8')

  // ===== 质量体检 =====
  const phrases = list.filter((w) => /\s/.test(w.word))
  const noMeaning = list.filter((w) => !w.meaning)
  console.log('\n===== 质量体检 =====')
  console.log('含空格（词组/短语）:', phrases.length, phrases.slice(0, 8).map((w) => w.word).join(' | '))
  console.log('无中文释义:', noMeaning.length, noMeaning.slice(0, 10).map((w) => w.word).join(', '))
  const longMeaning = list.filter((w) => w.meaning.length > 40)
  console.log('释义过长(>40字, 词典式多义项):', longMeaning.length, '如:', (longMeaning[0] || {}).meaning || '')

  // ===== 写出项目词库（原文件先备份）=====
  const target = path.join(BANKS, 'xiaoxue.json')
  const bak = path.join(BANKS, 'xiaoxue_old_2577.json.bak')
  if (fs.existsSync(target) && !fs.existsSync(bak)) {
    fs.copyFileSync(target, bak)
    console.log('\n已备份原词库 →', path.basename(bak))
  }
  // ★ id 前缀必须与旧词库不同：旧词库是 xx_0001…，老用户的进度按 id 存，
  //   若沿用同一批 id，旧进度会"张冠李戴"挂到新词上。
  const PEP_PREFIX = 'xxp_'
  const wordSet = {}
  list.forEach((w) => { wordSet[w.word.toLowerCase()] = 1 })
  const IRREGULAR = { went: 'go', woke: 'wake', ate: 'eat', ran: 'run', saw: 'see', took: 'take', got: 'get', made: 'make', came: 'come', did: 'do', had: 'have', was: 'be', were: 'be', been: 'be', said: 'say', told: 'tell', found: 'find', gave: 'give', knew: 'know', left: 'leave', felt: 'feel' }

  const bank = {
    id: 'xiaoxue',
    name: '小学英语 · 人教版教材（三年级起点）',
    count: list.length,
    words: list.map((w, i) => ({
      id: PEP_PREFIX + String(i + 1).padStart(4, '0'),
      word: w.word,
      phonetic: w.phonetic,
      meaning: w.meaning,
      grade: w.grade
    }))
  }
  fs.writeFileSync(target, JSON.stringify(bank), 'utf8')
  console.log('\n已写入教材版 →', target, (fs.statSync(target).size / 1024).toFixed(1) + ' KB', bank.count + ' 词')

  // ===== 精简版：去掉词组 + 屈折形式，落在课标「600~700 词」区间 =====
  const core = []
  const dropped = { phrase: 0, infl: 0 }
  list.forEach((w) => {
    const lw = w.word.toLowerCase().trim()
    if (/\s/.test(lw)) { dropped.phrase++; return }                       // 词组
    const base = IRREGULAR[lw] || (lw.replace(/(er|est|ed|ing|s)$/, ''))
    if (IRREGULAR[lw] || (base !== lw && wordSet[base])) { dropped.infl++; return }  // 屈折形式（younger / noodles / went）
    core.push(w)
  })
  const coreBank = {
    id: 'xiaoxue_core',
    name: '小学英语 · 核心词（不含词组）',
    count: core.length,
    words: core.map((w, i) => ({
      id: 'xxc_' + String(i + 1).padStart(4, '0'),
      word: w.word,
      phonetic: w.phonetic,
      meaning: w.meaning,
      grade: w.grade
    }))
  }
  fs.writeFileSync(path.join(BANKS, 'xiaoxue_core.json'), JSON.stringify(coreBank), 'utf8')
  console.log('已写入精简版 → xiaoxue_core.json', coreBank.count + ' 词',
    '（去掉词组 ' + dropped.phrase + ' 个、屈折形式 ' + dropped.infl + ' 个）')

  // ===== 同步词库索引 _index.json =====
  const idxPath = path.join(BANKS, '_index.json')
  try {
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'))
    const arr = Array.isArray(idx) ? idx : (idx.banks || idx.list)
    if (Array.isArray(arr)) {
      const setMeta = (id, name, count) => {
        const sizeKB = Math.round(fs.statSync(path.join(BANKS, id + '.json')).size / 1024)
        const hit = arr.find((b) => b.id === id)
        if (hit) { hit.name = name; hit.count = count; hit.sizeKB = sizeKB }
        else arr.push({ id, name, count, sizeKB })
      }
      setMeta('xiaoxue', bank.name, bank.count)
      setMeta('xiaoxue_core', coreBank.name, coreBank.count)
      fs.writeFileSync(idxPath, JSON.stringify(idx), 'utf8')
      console.log('已更新 _index.json（xiaoxue 改到 ' + bank.count + '，新增 xiaoxue_core ' + coreBank.count + '）')
    }
  } catch (e) { console.log('_index.json 更新失败（可手动处理）:', e.message) }
})().catch((e) => { console.error('失败:', e); process.exit(1) })
