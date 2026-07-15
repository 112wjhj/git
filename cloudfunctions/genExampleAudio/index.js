// 云函数：例句音频预生成
// 遍历公共例句库 _common_examples.json，为每个例句调用有道 TTS 合成音频，
// 上传到云存储 audio/examples/{word}.mp3，并将 fileID 写入 example_audio 集合。
//
// 调用方式（微信开发者工具云函数面板或云函数测试）：
//   全量生成：   { mode: 'common', limit: 50, skip: 0 }
//   指定词库：   { mode: 'bank', bankId: 'b1', limit: 50, skip: 0 }
//   重新生成单条：{ mode: 'one', word: 'apple' }
//
// 增量运行：数据库中已有 fileID 的单词自动跳过。
// 返回 nextSkip，客户端循环调用直到 nextSkip === 0 表示全部完成。

const cloud = require('wx-server-sdk')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const COLLECTION = 'example_audio'
const AUDIO_PREFIX = 'audio/examples/'
const YOUDAO_TTS = 'https://dict.youdao.com/dictvoice?audio='
const SLEEP_MS = 300   // 每条间隔，避免 TTS 接口限流

// ==================== 工具函数 ====================

function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** 从有道 TTS 下载音频 buffer */
function _downloadTTS(sentence) {
  const url = YOUDAO_TTS + encodeURIComponent(sentence) + '&type=2'
  return new Promise(resolve => {
    https.get(url, (res) => {
      if (res.statusCode !== 200) { resolve(null); return }
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        // 有道对无法合成的文本可能返回空或极小的响应
        resolve(buf.length > 100 ? buf : null)
      })
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })
}

/** 从云存储下载 JSON 文件（探测上传获取真实 fileID 格式） */
async function _downloadJSON(filename) {
  const probeName = '_probe_' + Date.now() + '.json'
  const probe = await cloud.uploadFile({
    cloudPath: 'cloudBanks/' + probeName,
    fileContent: Buffer.from('{}')
  })
  // probe.fileID = cloud://envId.bucketTag/cloudBanks/_probe_xxx.json
  const fileID = probe.fileID.replace(probeName, filename)
  console.log('[genExampleAudio] 下载:', fileID)

  const res = await cloud.downloadFile({ fileID })
  const content = res.fileContent.toString('utf8')
  return JSON.parse(content)
}

/** 解析例条值 "英文|中文" → { en, zh } */
function _parseEntry(val) {
  if (!val) return { en: '', zh: '' }
  if (typeof val === 'object' && val.en) return val
  if (typeof val === 'string') {
    const idx = val.indexOf('|')
    if (idx > 0) return { en: val.substring(0, idx).trim(), zh: val.substring(idx + 1).trim() }
  }
  return { en: '', zh: '' }
}

/** 写入/更新数据库记录 */
async function _upsertRecord(wordLower, sentence, fileID) {
  try {
    await db.collection(COLLECTION).add({
      data: { word: wordLower, sentence, fileID, createdAt: db.serverDate() }
    })
  } catch (e) {
    // 唯一索引冲突 → 更新
    if (e.errCode === -502003) {
      await db.collection(COLLECTION).where({ word: wordLower }).update({
        data: { sentence, fileID, updatedAt: db.serverDate() }
      })
    } else {
      console.warn('[genExampleAudio] DB写入失败:', wordLower, e.message)
    }
  }
}

/** 检查数据库中是否已有记录（增量跳过） */
async function _hasRecord(wordLower) {
  try {
    const { data: rows } = await db.collection(COLLECTION)
      .where({ word: wordLower }).limit(1).get()
    return rows && rows.length > 0 && rows[0].fileID
  } catch (e) {
    return false
  }
}

// ==================== 主逻辑 ====================

exports.main = async (event) => {
  const { mode = 'common', bankId, word: singleWord, limit = 50, skip = 0 } = event
  console.log('[genExampleAudio] 开始:', { mode, bankId, limit, skip })

  // ---- 1. 获取例句数据 ----
  let examples
  try {
    if (mode === 'bank' && bankId) {
      examples = await _downloadJSON(bankId + '_examples.json')
    } else if (mode === 'one' && singleWord) {
      examples = { [singleWord.toLowerCase()]: '' }
      // one 模式需要从公共库查例句文本
      const common = await _downloadJSON('_common_examples.json')
      const w = singleWord.toLowerCase()
      if (common[w]) examples[w] = common[w]
    } else {
      examples = await _downloadJSON('_common_examples.json')
    }
  } catch (e) {
    return { ok: false, error: '例句库下载失败: ' + e.message }
  }

  const allWords = Object.keys(examples)
  const total = allWords.length
  console.log('[genExampleAudio] 例句总数:', total)

  // ---- 2. 分批处理 ----
  const toProcess = (mode === 'one')
    ? allWords
    : allWords.slice(skip, skip + limit)

  let generated = 0, skipped = 0, failed = 0
  const errors = []

  for (const word of toProcess) {
    const wordLower = word.toLowerCase().trim()
    const entry = _parseEntry(examples[word])

    if (!entry.en) { skipped++; continue }

    // 增量检查
    if (mode !== 'one') {
      const existing = await _hasRecord(wordLower)
      if (existing) { skipped++; continue }
    }

    // TTS 合成
    const buffer = await _downloadTTS(entry.en)
    if (!buffer) {
      failed++
      errors.push({ word: wordLower, error: 'TTS下载失败' })
      await _sleep(SLEEP_MS)
      continue
    }

    // 上传云存储
    try {
      const uploadRes = await cloud.uploadFile({
        cloudPath: AUDIO_PREFIX + wordLower + '.mp3',
        fileContent: buffer
      })

      await _upsertRecord(wordLower, entry.en, uploadRes.fileID)
      generated++
      console.log('[genExampleAudio] ✅', wordLower, '(' + buffer.length + 'B)')
    } catch (e) {
      failed++
      errors.push({ word: wordLower, error: e.message })
    }

    await _sleep(SLEEP_MS)
  }

  const nextSkip = (mode === 'one') ? 0 : (skip + limit < total ? skip + limit : 0)

  return {
    ok: true,
    mode,
    total,
    processed: toProcess.length,
    generated,
    skipped,
    failed,
    nextSkip,
    errors: errors.slice(0, 10)
  }
}
