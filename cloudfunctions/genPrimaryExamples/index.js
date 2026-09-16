/**
 * ★ 批量生成例句（专为小学词库补例句用，也可给任何词表补）
 *
 * 背景：公共例句库 banks/_common_examples.json 是【按单词文本】索引的（值形如 "en|zh"），
 *      客户端下载后按单词查例句 —— 所以只要把缺的词补进这个文件，新词库立刻就有例句，
 *      与词库 id 无关。
 *
 * 用法（部署后，在微信开发者工具「云函数 → 本地调试/云端测试」或控制台调用）：
 *   wx.cloud.callFunction({
 *     name: 'genPrimaryExamples',
 *     data: { words: [{word:'pencil box', meaning:'铅笔盒'}, ...], batchWords: 10, maxWords: 150 }
 *   })
 *   → 返回 { ok, okCount, failCount, needMore, processed } ；
 *     若 needMore=true，说明这次没跑完，把返回的 remainWords 再传一次即可（可断点续跑）。
 *
 * 权限：仅管理员（环境变量 ADMIN_OPENIDS，逗号分隔）
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const { callAI } = require('./aiProvider')

const ADMIN_OPENIDS = (process.env.ADMIN_OPENIDS || '').split(',').map((s) => s.trim()).filter(Boolean)
const COMMON_PATH = 'cloudBanks/_common_examples.json'

function parseJSON(text) {
  var s = (text || '').trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\[[\s\S]*\]/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  return null
}

/** 一次让 AI 生成一批例句（比一个词一次调用省 10 倍时间） */
async function genBatch(items) {
  var lines = items.map(function (it, i) {
    return (i + 1) + '. ' + it.word + (it.meaning ? '（' + it.meaning + '）' : '')
  }).join('\n')
  var prompt = '请为下面每个词条各写一条地道的英语例句（小学/初中难度）。\n\n' + lines + '\n\n' +
    '要求：\n' +
    '1. 每条例句必须包含对应的词（词组就整条用上，不要拆开）\n' +
    '2. 例句必须体现所给释义，小学到初中能读懂，长度 8-16 词\n' +
    '3. 句子自然、地道、贴近生活\n' +
    '4. 每条给中文翻译\n\n' +
    '严格输出 JSON 数组，不要任何其他内容：\n' +
    '[{"word":"词条","en":"英文例句","zh":"中文翻译"}]'
  var res = await callAI({ messages: [{ role: 'user', content: prompt }] })
  if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'AI 调用失败' }
  var data = parseJSON(res.content)
  if (!Array.isArray(data)) return { ok: false, error: 'AI 返回不是数组' }
  return { ok: true, data: data }
}

exports.main = async (event) => {
  // ===== 管理员校验 =====
  try {
    var wxContext = cloud.getWXContext()
    var openid = wxContext.OPENID || ''
    if (ADMIN_OPENIDS.length && ADMIN_OPENIDS.indexOf(openid) < 0) {
      return { ok: false, error: '仅管理员可调用' }
    }
  } catch (e) { /* 本地调试无 context 时放行 */ }

  var words = Array.isArray(event && event.words) ? event.words : []
  if (!words.length) return { ok: false, error: '缺少 words（[{word, meaning}]）' }
  var batchWords = Math.min(Math.max(Number(event.batchWords) || 10, 4), 20)
  var maxWords = Math.min(Math.max(Number(event.maxWords) || 150, 10), 200)
  var todo = words.slice(0, maxWords)
  var remain = words.slice(maxWords)

  // ===== 排队：每 batchWords 个词一次 AI 调用 =====
  var results = []
  var okCount = 0, failCount = 0
  for (var i = 0; i < todo.length; i += batchWords) {
    var chunk = todo.slice(i, i + batchWords)
    var r = await genBatch(chunk)
    if (r.ok) {
      r.data.forEach(function (d) {
        if (d && d.word && d.en && d.zh) { results.push(d); okCount++ }
      })
    } else {
      failCount += chunk.length
      console.error('[genPrimaryExamples] 本批失败:', r.error)
    }
    if (i + batchWords < todo.length) await new Promise(function (res) { setTimeout(res, 300) })
  }

  if (!results.length) {
    return { ok: false, error: '这一轮没有生成成功，可重试', okCount: 0, failCount: failCount, remainWords: todo.concat(remain) }
  }

  // ===== 合并进公共例句库（下载 → 合并 → 上传）=====
  try {
    var probe = await cloud.uploadFile({
      cloudPath: 'cloudBanks/_probe_gen_primary.json',
      fileContent: Buffer.from(JSON.stringify({ t: Date.now() }))
    })
    var fileID = probe.fileID.replace('_probe_gen_primary.json', '_common_examples.json')
    var down = await cloud.downloadFile({ fileID })
    var common = JSON.parse(down.fileContent.toString('utf8'))

    var updated = 0
    results.forEach(function (d) {
      // 公共例句库的 key 统一用小写单词文本，值 "en|zh"
      var key = String(d.word).toLowerCase().trim()
      if (key && (d.en || d.zh)) {
        if (!common[key]) updated++          // 只补空缺，不覆盖别人已有的
        if (!common[key]) common[key] = d.en + '|' + d.zh
      }
    })

    await cloud.uploadFile({
      cloudPath: COMMON_PATH,
      fileContent: Buffer.from(JSON.stringify(common), 'utf8')
    })
    console.log('[genPrimaryExamples] 新增', updated, '条，公共库现', Object.keys(common).length, '条')
    return {
      ok: true,
      okCount: okCount,
      failCount: failCount,
      added: updated,
      total: Object.keys(common).length,
      processed: todo.length,
      needMore: remain.length > 0,
      remainWords: remain
    }
  } catch (e) {
    console.error('[genPrimaryExamples] 写入失败:', e)
    return { ok: false, error: '写入例句库失败: ' + (e.message || e), okCount: okCount }
  }
}
