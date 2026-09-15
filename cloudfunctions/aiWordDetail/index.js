/**
 * AI 单词详解（基础三维度）— 混元3 + 云数据库缓存
 *
 * ★ 策略调整：只生成基础三维度（词根词缀、近义词辨析、常见搭配），预生成存库，免费查看。
 *   联想记忆 + 地道例句（融入难词组）改为实时生成（aiGenerateWordDetail），付费查看。
 *
 * 架构：先查 DB → DB 有则返回 → DB 无则调混元 → 写入 DB → 返回
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const { callAI } = require('./aiProvider')

const COLLECTION = 'wordDetails'

/** 从 DB 批量读取缓存 */
async function getFromDB(words) {
  try {
    const keys = words.map(w => w.word.toLowerCase().trim())
    const res = await db.collection(COLLECTION)
      .where({ word: _.in(keys) })
      .limit(20)
      .get()
    const map = {}
    ;(res.data || []).forEach(r => { map[r.word] = r })
    return map
  } catch (e) {
    return {}
  }
}

/** 写入 DB（upsert）
 *  ★ 云成本审计：原来每个词都先 `where().get()` 查一次再写入（20 词 = 1 读 + 1 写/词 = 41 次 DB 操作）。
 *   调用方 main 进来时已经用 getFromDB 查过一遍，这里直接复用那份结果：
 *   已存在的用 doc(_id) 更新，不存在的直接 add —— 省掉 N 次多余的查询。 */
async function saveToDB(entries, knownMap) {
  const known = knownMap || {}
  for (const e of entries) {
    if (!e.word) continue
    const exist = known[e.word.toLowerCase().trim()]
    try {
      if (exist && exist._id) {
        await db.collection(COLLECTION).doc(exist._id).update({ data: e })
      } else {
        await db.collection(COLLECTION).add({ data: e })
      }
    } catch (err) {
      if (err.errCode === -502005) {
        try { await db.createCollection(COLLECTION) } catch (e2) {}
        try { await db.collection(COLLECTION).add({ data: e }) } catch (e3) {}
      }
    }
  }
}

function parseJSON(text) {
  if (!text) return null
  const clean = (text || '').trim()
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?\s*```\s*$/, '')
  try { return JSON.parse(clean) } catch (e) {}
  const match = clean.match(/\[[\s\S]*\]/)
  if (match) { try { return JSON.parse(match[0]) } catch (e) {} }
  return null
}

/** 调混元生成基础三维度（词根词缀、近义词辨析、常见搭配） */
async function callHunyuan(words) {
  const wordList = words.map((w, i) =>
    (i + 1) + '. ' + w.word + '（释义：' + (w.meaning || '').substring(0, 40) + '）'
  ).join('\n')

  const prompt = [
    '你是英语词汇教学专家。为以下每个单词生成基础详解（词根词缀、近义词辨析、常见搭配），只返回纯 JSON 数组，不要额外文字。',
    '',
    'JSON数组格式，每个元素包含：',
    '"word"：单词',
    '"root"：词根词缀拆解，格式"前缀+词根=字面含义→引申含义"，无则写"暂无词根词缀拆解"',
    '"synonymDiff"：1-2个近义词辨析，点明核心区别，无则写"暂无近义词辨析"',
    '"collocations"：1-2个高频搭配+中文释义，每个搭配一行',
    '',
    '示例：[{"word":"abandon","root":"a（到）+ bandon（命令）= 交到别人命令之下 → 放弃、抛弃","synonymDiff":"vs desert：abandon强调彻底放弃不再管","collocations":"abandon hope 放弃希望\\nabandon oneself to 沉溺于"}]',
    '',
    '单词列表：', wordList
  ].join('\n')

  console.log('[aiWordDetail] 调混元处理', words.length, '词')

  const text = await callAI({
    provider: 'hunyuan',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7,
    maxRetries: 1
  })

  const data = parseJSON(text)
  if (!data || !Array.isArray(data)) {
    console.error('[aiWordDetail] JSON解析失败:', (text || '').substring(0, 200))
    return null
  }
  return data
}

exports.main = async (event) => {
  const { words } = event
  if (!words || !Array.isArray(words) || words.length === 0) {
    return { ok: false, error: '缺少 words' }
  }

  const batch = words.slice(0, 20)
  const start = Date.now()
  console.log('[aiWordDetail] 请求', batch.length, '词:', batch.map(w => w.word).join(', '))

  // ① 查 DB 缓存
  const dbMap = await getFromDB(batch)
  const cached = []
  const missing = []
  batch.forEach(w => {
    const key = w.word.toLowerCase().trim()
    if (dbMap[key]) cached.push(dbMap[key])
    else missing.push(w)
  })
  console.log('[aiWordDetail] DB缓存命中:', cached.length, '| 需生成:', missing.length)

  // ② 缺失的调混元
  let aiData = []
  if (missing.length > 0) {
    aiData = await callHunyuan(missing) || []
  }

  // ③ 写入 DB（复用 ① 已经查到的 dbMap，避免每词再查一次）
  const toSave = aiData.filter(d => d.word)
  if (toSave.length > 0) {
    await saveToDB(toSave, dbMap)
    console.log('[aiWordDetail] DB写入:', toSave.length, '条')
  }

  // ④ 合并结果（只含基础三维度）
  const results = batch.map(w => {
    const key = w.word.toLowerCase().trim()
    const cachedItem = dbMap[key]
    if (cachedItem) return { word: w.word, meaning: w.meaning || '', root: cachedItem.root || '', synonymDiff: cachedItem.synonymDiff || '', collocations: cachedItem.collocations || '' }
    const aiItem = aiData.find(d => d.word && d.word.toLowerCase() === key)
    if (aiItem) return { word: w.word, meaning: w.meaning || '', root: aiItem.root || '', synonymDiff: aiItem.synonymDiff || '', collocations: aiItem.collocations || '' }
    return { word: w.word, meaning: w.meaning || '', root: '', synonymDiff: '', collocations: '' }
  })

  const elapsed = Date.now() - start
  console.log('[aiWordDetail] 完成 | 耗时:', elapsed, 'ms | 结果:', results.length, '条')

  return { ok: true, data: results, cached: cached.length, fromAI: toSave.length }
}
