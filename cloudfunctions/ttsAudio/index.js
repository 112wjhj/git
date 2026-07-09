// 云函数：单词发音代理（有道下载 → 云存储上传 → 写入缓存数据库）
// 查询逻辑：优先读数据库缓存，命中则直接返回云存储地址，不重复下载
const cloud = require('wx-server-sdk')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event) => {
  const { word } = event
  if (!word) return { err: '缺少 word 参数' }

  const collection = db.collection('word_audio_cache')

  // ====== 1. 查数据库缓存 ======
  try {
    const { data: rows } = await collection.where({ word }).limit(1).get()
    if (rows && rows.length > 0 && rows[0].cloudFileID) {
      // 数据库命中 → 直接返回云存储临时链接（不消耗有道下载）
      const urlRes = await cloud.getTempFileURL({
        fileList: [rows[0].cloudFileID]
      })
      const playUrl = urlRes.fileList[0] && urlRes.fileList[0].tempFileURL
      if (playUrl) {
        return { url: playUrl, word, cached: true }
      }
      // tempFileURL 过期或失败，继续走下载流程
    }
  } catch (e) {
    // 集合可能不存在或查询失败，继续走下载流程
    console.warn('[ttsAudio] 数据库查询失败:', e.message)
  }

  // ====== 2. 从有道下载音频 ======
  const youdaoUrl = 'https://dict.youdao.com/dictvoice?audio='
    + encodeURIComponent(word) + '&type=1'

  const buffer = await new Promise((resolve) => {
    https.get(youdaoUrl, (res) => {
      if (res.statusCode !== 200) { resolve(null); return }
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })

  if (!buffer || buffer.length === 0) {
    return { err: '下载失败', word }
  }

  // ====== 3. 上传云存储 ======
  try {
    const uploadRes = await cloud.uploadFile({
      cloudPath: 'ttsCache/' + encodeURIComponent(word) + '.mp3',
      fileContent: buffer
    })

    // ====== 4. 写入数据库缓存（供后续用户复用）======
    try {
      await collection.add({
        data: {
          word,
          cloudFileID: uploadRes.fileID,
          createdAt: db.serverDate()
        }
      })
    } catch (e) {
      // 唯一索引冲突 → 单词已被其他调用写入，忽略即可
      if (e.errCode !== -502003) {
        console.warn('[ttsAudio] 写入数据库失败:', e.message)
      }
    }

    // ====== 5. 返回 fileID + 有道直链双重保险 ======
    const urlRes = await cloud.getTempFileURL({
      fileList: [uploadRes.fileID]
    })
    const playUrl = urlRes.fileList[0] && urlRes.fileList[0].tempFileURL
    return {
      url: playUrl || '',
      directUrl: youdaoUrl,          // 有道直链兜底（慢但可靠）
      fileID: uploadRes.fileID,      // 客户端重取临时链接
      word,
      cached: false
    }

  } catch (e) {
    return { err: e.message, word }
  }
}
