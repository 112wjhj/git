/**
 * 批量修复例句云函数
 * 
 * 读取修复清单 fix_list.json → 逐个调用 aiFixExample → 写入 _common_examples.json
 * 
 * 部署后在微信开发者工具中调用一次即可：
 *   wx.cloud.callFunction({ name: 'batchFixExamples' })
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const https = require('https')
const { callAI } = require('./aiProvider')

// ★ 安全修复（审计 数据管理域 S-2）：本函数会触发最多 50 次 AI 调用并覆盖共享例句文件，
//   必须仅限管理员调用——入口校验 openid 白名单（环境变量 ADMIN_OPENIDS，逗号分隔，勿硬编码真实 openid）
const ADMIN_OPENIDS = (process.env.ADMIN_OPENIDS || '').split(',').map(function (s) { return s.trim() }).filter(Boolean)

// 复用 aiFixExample 的调用逻辑

// ====== 修复清单 ======
// 从 audit_final.py 的排查结果提取：
// 1. 例句不含该单词的（88个）
// 2. 例句含义与释义不匹配的（3131个，取核心释义中最常用的场景）
// ★ 修复（审计 数据管理域 S-3）：fix_list.json 缺失时降级为空清单，避免模块加载即崩溃
let FIX_LIST = { '需修复列表': [] }
try {
  FIX_LIST = require('./fix_list.json')
} catch (e) {
  console.warn('[batchFixExamples] fix_list.json 缺失，以空清单运行（仅测试鉴权）:', e.message || e)
}

/** JSON 容错解析 */
function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  return null
}

/** 校验例句是否包含目标单词 */
function validateExample(word, en) {
  if (!en || typeof en !== 'string') return false
  if (en.length < 10) return false
  var w = word.toLowerCase().trim()
  var re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*\\b', 'i')
  if (re.test(en)) return true
  if (w.length >= 4) {
    var stem = w.substring(0, Math.min(4, w.length - 1))
    var re2 = new RegExp('\\b' + stem + '\\w*\\b', 'i')
    if (re2.test(en)) return true
  }
  return false
}

/** 为单个单词生成例句 */
async function generateExample(word, meaning, pos) {
  var prompt = '请为单词 "' + word + '" 生成一条地道的英语例句。\n\n'
  prompt += '释义：' + (meaning || '(无)') + '\n'
  if (pos) prompt += '词性：' + pos + '\n'
  prompt += '\n要求：\n'
  prompt += '1. 例句必须准确体现上述释义，不能有歧义\n'
  prompt += '2. 例句必须包含单词 "' + word + '"（可以用其变形形式）\n'
  prompt += '3. 例句自然、地道、常用\n'
  prompt += '4. 例句长度适中（10-20个词）\n'
  prompt += '5. 附带中文翻译\n\n'
  prompt += '输出格式（严格JSON，不要其他内容）：\n'
  prompt += '{"en": "英文例句", "zh": "中文翻译"}'

  try {
    var content = await callAI({ messages: [{ role: 'user', content: prompt }] })
    if (!content) return { ok: false, error: 'AI 返回为空' }

    var parsed = parseJSON(content)
    if (!parsed || !parsed.en || !parsed.zh) {
      return { ok: false, error: '格式错误', raw: content.substring(0, 200) }
    }

    if (!validateExample(word, parsed.en)) {
      return { ok: false, error: '不包含目标单词', data: parsed }
    }

    return { ok: true, data: { en: parsed.en.trim(), zh: parsed.zh.trim() } }
  } catch (e) {
    return { ok: false, error: e.message || 'AI 调用失败' }
  }
}

exports.main = async (event) => {
  // ★ 安全修复（审计 数据管理域 S-2）：管理员白名单校验（防止任意用户触发 50 次 AI 调用并覆盖共享例句）
  const callerOpenid = cloud.getWXContext().OPENID || ''
  if (ADMIN_OPENIDS.indexOf(callerOpenid) < 0) {
    console.warn('[batchFixExamples] 非管理员调用被拒绝:', callerOpenid)
    return { ok: false, error: '无权限' }
  }
  const { mode } = event || {}  // mode: 'test' | 'full' | 'not_contain_only'
  
  var fixItems = FIX_LIST['需修复列表'] || []
  if (mode === 'not_contain_only') {
    fixItems = fixItems.filter(function(item) {
      return item.reason && item.reason.indexOf('不含该单词') >= 0
    })
  }
  
  console.log('[batchFixExamples] 待修复:', fixItems.length, '条')
  
  // 限制：每次最多处理 50 条（云函数超时 20s）
  var batch = fixItems.slice(0, 50)
  
  var results = []
  var successCount = 0
  var failCount = 0
  
  for (var i = 0; i < batch.length; i++) {
    var item = batch[i]
    var word = item.word
    var meaning = item.meaning || ''
    var pos = item.pos || ''
    
    console.log('[batchFixExamples] 处理', (i+1) + '/' + batch.length, word)
    
    var result = await generateExample(word, meaning, pos)
    
    if (result.ok) {
      successCount++
      results.push({
        word: word,
        new_en: result.data.en,
        new_zh: result.data.zh
      })
      console.log('  ✅', word, ':', result.data.en.substring(0, 40))
    } else {
      failCount++
      results.push({
        word: word,
        error: result.error
      })
      console.log('  ❌', word, ':', result.error)
    }
    
    // 限流：每2个请求间隔 500ms
    if (i % 2 === 1) {
      await new Promise(function(r) { setTimeout(r, 500) })
    }
  }
  
  // 如果成功生成了例句，写入云存储
  if (successCount > 0) {
    try {
      // 下载当前 _common_examples.json
      const probe = await cloud.uploadFile({
        cloudPath: 'cloudBanks/_probe_batch_fix.json',
        fileContent: Buffer.from(JSON.stringify({ t: Date.now() }))
      })
      const fileID = probe.fileID.replace('_probe_batch_fix.json', '_common_examples.json')
      
      const downloadRes = await cloud.downloadFile({ fileID })
      var commonData = JSON.parse(downloadRes.fileContent.toString('utf8'))
      
      // 更新例句
      var updated = 0
      for (var j = 0; j < results.length; j++) {
        var r = results[j]
        if (r.new_en && r.new_zh) {
          commonData[r.word] = r.new_en + '|' + r.new_zh
          updated++
        }
      }
      
      // 写回云存储
      const uploadRes = await cloud.uploadFile({
        cloudPath: 'cloudBanks/_common_examples.json',
        fileContent: Buffer.from(JSON.stringify(commonData, null, 2))
      })
      
      console.log('[batchFixExamples] ✅ 写入完成, 更新', updated, '条, 新fileID:', uploadRes.fileID)
      
      return {
        ok: true,
        mode: mode || 'default',
        total: batch.length,
        success: successCount,
        fail: failCount,
        written: updated,
        fileID: uploadRes.fileID
      }
    } catch (e) {
      console.error('[batchFixExamples] 写入失败:', e.message)
      return {
        ok: false,
        error: '写入失败: ' + e.message,
        results: results
      }
    }
  }
  
  return {
    ok: true,
    mode: mode || 'default',
    total: batch.length,
    success: successCount,
    fail: failCount,
    results: results
  }
}
