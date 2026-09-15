// 云函数：单词发音代理（有道下载 → 云存储上传 → 写入缓存数据库）
// 查询逻辑：优先读数据库缓存，命中则直接返回云存储地址，不重复下载
const cloud = require('wx-server-sdk')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event) => {
  // ★ 成本与安全加固（云成本审计）：原来 word 无任何校验，传入任意超长随机串都会
  //   触发一次"下载有道音频 + 上传云存储 + 写库"，可被用来灌满云存储与账单。
  const rawWord = event && event.word
  const word = typeof rawWord === 'string' ? rawWord.trim() : ''
  if (!word) return { err: '缺少 word 参数' }
  // 长度上限 60：核对了 131,822 条词库词条，最长的一条是 41 字符的短语
  //（"preservation and transportation of samples"），放宽到 60 不会误伤任何真实词条，
  //  同时仍然挡住超长随机串灌云存储的滥用。
  if (word.length > 60 || !/[A-Za-z]/.test(word) || /[\r\n\t\u0000-\u001f]/.test(word)) {
    return { err: 'word 参数不合法' }
  }

  const collection = db.collection('word_audio_cache')

  // ★ 坏记录上报（客户端播放云端链接失败时调用）：管理员权限删除缓存记录
  //   客户端直连数据库删除无权限（记录是云函数创建的），必须走这里
  //   ★ 加固（云成本审计）：必须带上客户端实际拿到的 fileID 且与库中记录一致才允许删除。
  //     否则任何人传 { action:'reportBroken', word:'xxx' } 就能按单词名批量删掉全网音频缓存
  //     → 所有用户重新触发"下载+上传+写库"，是纯粹的放大浪费。
  if (event.action === 'reportBroken') {
    const reportFileID = event.fileID
    if (!reportFileID || typeof reportFileID !== 'string') {
      return { ok: false, error: '缺少 fileID（加固后必须携带实际播放的 fileID）' }
    }
    try {
      const { data: rows } = await collection.where({ word }).limit(1).get()
      if (!rows || rows.length === 0) return { ok: true }
      if (rows[0].cloudFileID !== reportFileID) {
        console.warn('[ttsAudio] reportBroken fileID 不匹配，拒绝删除:', word)
        return { ok: false, error: 'fileID 不匹配' }
      }
      await collection.where({ word }).remove()
      console.log('[ttsAudio] 坏记录已删除:', word)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  // 有道直链（提前定义，缓存命中时也要附带，供客户端降级用）
  const youdaoUrl = 'https://dict.youdao.com/dictvoice?audio='
    + encodeURIComponent(word) + '&type=1'

  // ====== 1. 查数据库缓存 ======
  try {
    const { data: rows } = await collection.where({ word }).limit(1).get()
    if (rows && rows.length > 0 && rows[0].cloudFileID) {
      // 数据库命中 → 获取临时链接并验证有效性
      const urlRes = await cloud.getTempFileURL({
        fileList: [rows[0].cloudFileID]
      })
      const item = urlRes.fileList[0]
      const playUrl = item && item.tempFileURL

      // ★ 关键修复：检查 status 字段，403/404 表示云存储文件已失效
      // 此时必须删除数据库缓存记录并重新下载，否则所有设备都会反复拿到无效链接
      if (playUrl && item.status !== 403 && item.status !== 404) {
        // ★ 附带 directUrl + fileID：getTempFileURL 只能验证"签名链接生成成功"，
        //   真实下载仍可能 403（特殊字符路径等），客户端需要降级字段兜底
        return { url: playUrl, directUrl: youdaoUrl, fileID: rows[0].cloudFileID, word, cached: true }
      }

      // ★ 云存储文件已失效 → 清除数据库中的过期记录
      console.warn('[ttsAudio] 云存储文件已失效，清理缓存:', word, item && item.status)
      try {
        await collection.where({ word }).remove()
      } catch (e) {
        console.warn('[ttsAudio] 清理缓存失败:', e.message)
      }
      // 继续走下载流程
    }
  } catch (e) {
    // 集合可能不存在或查询失败，继续走下载流程
    console.warn('[ttsAudio] 数据库查询失败:', e.message)
  }

  // ====== 2. 从有道下载音频 ======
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
    // ★ encodeURIComponent 不编码 ()'!~* 等字符，路径含这些字符时 CDN 验签会 403
    //   （如 "a (an)" → a%20(an).mp3 下载 403），统一替换为下划线
    const safeName = encodeURIComponent(word).replace(/[()'!~*]/g, '_')
    const uploadRes = await cloud.uploadFile({
      cloudPath: 'ttsCache/' + safeName + '.mp3',
      fileContent: buffer
    })

    // ====== 4. 写入数据库缓存（供后续用户复用）======
    try {
      await collection.add({
        data: {
          word,
          cloudFileID: uploadRes.fileID,
          updatedAt: db.serverDate(),
          createdAt: db.serverDate()
        }
      })
    } catch (e) {
      // 唯一索引冲突 → 单词已被其他调用写入，更新 fileID
      if (e.errCode === -502003) {
        try {
          await collection.where({ word }).update({
            data: {
              cloudFileID: uploadRes.fileID,
              updatedAt: db.serverDate()
            }
          })
        } catch (updateErr) {
          console.warn('[ttsAudio] 更新数据库失败:', updateErr.message)
        }
      } else {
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
