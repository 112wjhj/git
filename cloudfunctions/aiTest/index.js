/**
 * AI 测试 v5 — 确认 hy3 体验模型正常调用
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event, context) => {
  console.log('[aiTest5] 开始 | 时间:', new Date().toISOString())

  try {
    const ai = cloud.ai()
    const model = ai.createModel('cloudbase')

    console.log('[aiTest5] 调用 generateText | model: hy3')
    const result = await model.generateText({
      model: 'hy3',
      messages: [{ role: 'user', content: '你好，请用一句话介绍你自己' }]
    })

    console.log('[aiTest5] ✅ 成功 | text:', (result.text || '').slice(0, 200))
    console.log('[aiTest5] usage:', JSON.stringify(result.usage))
    return { ok: true, text: result.text, usage: result.usage }
  } catch (e) {
    console.error('[aiTest5] ❌ 失败:', e.message)
    console.error('[aiTest5] errCode:', e.errCode)
    return { ok: false, error: e.message, errCode: e.errCode }
  }
}
