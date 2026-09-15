// 云函数：文章全文朗读音频合成
// 输入: { sentences: ["句1", "句2", ...], voiceType?: number }
// 输出: { ok, total, audio: [{ i, url }], failed }
//
// ★ 双通道 + 重试（环境变量 TTS_PROVIDER 指定主通道）：
//   'tencent' — 腾讯云 TextToVoice（音色更好；需语音合成资源包，已领取）
//   'youdao'  — 有道 dictvoice（免费；服务端连续调用易被限流，仅作备用）
//   主通道失败自动切备用，每通道重试 2 次，间隔 400ms
// ★ 句级 hash 缓存（DB article_audio_cache + 云存储 audio/article/<hash>.mp3），
//   同一句子全平台只合成一次；重听零成本。合成中途超时/失败，重试只补缺句。

const cloud = require('wx-server-sdk')
const https = require('https')
const crypto = require('crypto')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const COL = 'article_audio_cache'
const STORAGE_PREFIX = 'audio/article/'
const YOUDAO_TTS = 'https://dict.youdao.com/dictvoice?audio='

let ttsClient = null
function getTencentClient() {
  if (!ttsClient) {
    const tencentcloud = require('tencentcloud-sdk-nodejs-tts')
    const Client = tencentcloud.tts.v20190823.Client
    ttsClient = new Client({
      credential: {
        secretId: process.env.TENCENT_SECRET_ID,
        secretKey: process.env.TENCENT_SECRET_KEY
      },
      region: 'ap-guangzhou',
      profile: { httpProfile: { endpoint: 'tts.tencentcloudapi.com', reqTimeout: 30 } }
    })
  }
  return ttsClient
}

function _sha1(s) {
  return crypto.createHash('sha1').update(s).digest('hex')
}

function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** 有道 TTS（服务端下载） */
function _youdaoTTS(text) {
  const url = YOUDAO_TTS + encodeURIComponent(text) + '&type=2'
  return new Promise(resolve => {
    https.get(url, res => {
      if (res.statusCode !== 200) { resolve(null); return }
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        resolve(buf.length > 100 ? buf : null)
      })
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })
}

/** 腾讯云 TTS（神经音色） */
async function _tencentTTS(text, voiceType) {
  const res = await getTencentClient().TextToVoice({
    Text: text,
    SessionId: _sha1(text).slice(0, 16),
    Volume: 0,
    Speed: 0,
    ProjectId: 0,
    VoiceType: voiceType,
    ModelType: 1
  })
  const buf = Buffer.from(res.Audio, 'base64')
  if (buf.length < 100) throw new Error('empty audio')
  return buf
}

/** 按指定通道合成，失败换备用通道，再失败各重试一次 */
async function _synthWithFallback(text, voiceType, primary) {
  const order = primary === 'tencent' ? ['tencent', 'youdao'] : ['youdao', 'tencent']
  for (const p of order) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const buf = p === 'tencent' ? await _tencentTTS(text, voiceType) : await _youdaoTTS(text)
        if (buf) return buf
      } catch (e) { /* 换下一通道 */ }
      await _sleep(400)
    }
  }
  return null
}

// ★ 云成本审计：集合存在性只需确认一次，模块级标记后不再每次调用都打一次管理面 API
let _colReady = false
async function _ensureCollection() {
  if (_colReady) return
  try { await db.createCollection(COL) } catch (e) { /* 已存在 */ }
  _colReady = true
}

async function main(event) {
  const primary = process.env.TTS_PROVIDER || 'tencent'
  const voiceType = Number(event.voiceType || process.env.TTS_VOICE_TYPE || 0)
  const sentences = (event.sentences || [])
    .map(s => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 100)  // 单次上限 100 句，防止异常调用

  if (!sentences.length) return { ok: false, error: 'no sentences' }

  await _ensureCollection()

  // ★ 云成本审计：原来在下面的 for 循环里逐句查库（100 句 = 100 次 DB 读），
  //   改为循环前一次批量查（每 50 个 hash 一批），未命中的句子才去合成。
  const hashes = sentences.map(t => _sha1(primary + '|' + voiceType + '|' + t))
  const cachedMap = Object.create(null)
  try {
    for (let ci = 0; ci < hashes.length; ci += 50) {
      const slice = hashes.slice(ci, ci + 50)
      const r = await db.collection(COL).where({ hash: _.in(slice) }).limit(100).get()
      ;(r.data || []).forEach(row => { if (row.hash && row.fileID) cachedMap[row.hash] = row.fileID })
    }
    console.log('[ttsArticleAudio] 批量缓存命中:', Object.keys(cachedMap).length, '/', hashes.length)
  } catch (e) {
    console.warn('[ttsArticleAudio] 批量查缓存失败（按未命中处理）:', e.message)
  }

  const audio = []
  for (let i = 0; i < sentences.length; i++) {
    const text = sentences[i]
    const hash = hashes[i]
    // ① DB 缓存命中（循环前已批量查好，见上）
    let fileID = cachedMap[hash] || null

    // ② 未命中 → 合成（双通道兜底）+ 上传 + 记录
    if (!fileID) {
      try {
        const buf = await _synthWithFallback(text, voiceType, primary)
        if (!buf) throw new Error('all providers failed')
        const up = await cloud.uploadFile({
          cloudPath: STORAGE_PREFIX + hash + '.mp3',
          fileContent: buf
        })
        fileID = up.fileID
        try { await db.collection(COL).add({ data: { hash, fileID, createdAt: Date.now() } }) } catch (e) {}
      } catch (e) {
        audio.push({ i, url: null, error: String(e.message || e).slice(0, 120) })
        continue
      }
    }
    audio.push({ i, fileID })
  }

  // ③ 批量换临时链接（服务端一次取完，前端直接播）
  const withFile = audio.filter(a => a.fileID)
  if (withFile.length) {
    try {
      const r = await cloud.getTempFileURL({ fileList: withFile.map(a => a.fileID) })
      const map = {}
      ;(r.fileList || []).forEach(f => { if (f.tempFileURL) map[f.fileID] = f.tempFileURL })
      audio.forEach(a => { if (a.fileID && map[a.fileID]) a.url = map[a.fileID] })
    } catch (e) {}
  }

  const okCount = audio.filter(a => a.url).length
  return { ok: okCount > 0, total: sentences.length, okCount, audio, provider: primary }
}

exports.main = main
