/**
 * wordService — 词库操作
 * 
 * 职责：词库查询、单词获取、入学考试逻辑
 * 调用：云函数 wordBank
 */

const CLOUD_FN = 'wordBank'

/**
 * 获取所有可用词库
 */
async function getWordBanks() {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getBanks' }
  })
  return res.result.data || []
}

/**
 * 获取单个词库详情
 */
async function getWordBank(bankId) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getBank', bankId }
  })
  return res.result.data
}

/**
 * 获取词库下的所有单词
 */
async function getWordsByBank(bankId) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getWords', bankId }
  })
  return res.result.data || []
}

/**
 * 根据 ID 批量获取单词详情
 */
async function getWordsByIds(wordIds) {
  if (!wordIds || wordIds.length === 0) return []
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getWordsByIds', wordIds }
  })
  return res.result.data || []
}

module.exports = {
  getWordBanks,
  getWordBank,
  getWordsByBank,
  getWordsByIds
}
