/**
 * 云函数：查询单词释义（有道词典 API 兜底）
 * ─────────────────────────────
 * ★ 当全局词库和 BASIC_WORD_MAP 都查不到时调用
 * ★ 查到后客户端缓存到 localStorage，下次秒出
 * ★ 返回：{ ok, word, meaning, phonetic }
 * ★ 使用 Node.js 内置 https 模块，不消耗云开发资源点
 */

const cloud = require('wx-server-sdk')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event) => {
  const { word } = event
  if (!word || typeof word !== 'string') {
    return { ok: false, error: '缺少 word 参数' }
  }

  const query = word.trim().toLowerCase()
  console.log('[queryWord] 查询:', query)

  try {
    // ★ 调用有道词典 JSON API（免费，不消耗资源点）
    var url = 'https://dict.youdao.com/jsonapi?q=' + encodeURIComponent(query) + '&apiversion=3&client=mobile&jsonversion=3'

    var res = await new Promise(function (resolve, reject) {
      https.get(url, function (resp) {
        var data = ''
        resp.on('data', function (chunk) { data += chunk })
        resp.on('end', function () {
          try { resolve(JSON.parse(data)) } catch (e) { reject(e) }
        })
      }).on('error', reject)
    })

    var meaning = ''
    var phonetic = ''

    // 方式1：从 simple.word 提取词典释义
    if (res.simple && res.simple.word && res.simple.word.length > 0) {
      var w = res.simple.word[0]
      if (w.phonetic) phonetic = w.phonetic
      if (w.trans && w.trans.length > 0) {
        meaning = w.trans.map(function (t) { return t.tran || '' }).filter(Boolean).join('; ')
      }
    }

    // 方式2：从 fanyi.tran 提取翻译（兜底）
    if (!meaning && res.fanyi && res.fanyi.tran) {
      meaning = res.fanyi.tran
    }

    // 方式3：从 meta 提取音标（兜底）
    if (!phonetic && res.meta && res.meta.phonetic) {
      phonetic = res.meta.phonetic
    }

    if (meaning) {
      console.log('[queryWord] ✅', query, '→', meaning.slice(0, 30), '|', phonetic)
      return { ok: true, word: query, meaning: meaning, phonetic: phonetic }
    }

    console.log('[queryWord] ❌ 未找到释义:', query)
    return { ok: false, error: '未找到释义' }

  } catch (e) {
    console.error('[queryWord] 异常:', e.message)
    return { ok: false, error: e.message || '查询失败' }
  }
}
