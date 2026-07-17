/**
 * 背词方法指导 — 文案库
 * ─────────────────────────────
 * ★ 打卡弹窗贴士已移除（改用 motivation.js），本文件仅保留标记词提示 + 召回文案
 *   - getMarkedManyTip: 标记大量"不认识"时的语境记忆法提示（finishStudy 用）
 *   - getComebackTip: 3天未学习的暖心召回（首页用）
 */

// ==================== 场景1：标记大量"不认识" → 语境记忆法 ====================
var TIPS_MARKED_MANY = [
  { text: '一次记不住很正常。回头把例句连起来读几遍，在语境里自然就记住了。', action: '' },
  { text: '死磕不如换角度。试着用这些词造几个句子，在语境里比在列表里好记多了。', action: '' },
  { text: '标记的词说明需要重点突破。用 30 分钟集中攻克，每个词读例句三遍。', action: '' }
]

// ==================== 场景2：3 天未学习 → 暖心召回 ====================
var TIPS_COMEBACK = [
  '好久不见！趁有整块时间集中复习一波，找回记忆特别快。',
  '休息了几天？大脑在休息期也在巩固记忆。回来集中学 20 分钟找找感觉。',
  '回来就好！之前的进度还在。今天抽段时间集中攻克，效率最高。'
]

// ==================== 工具函数 ====================

function _random(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

function getMarkedManyTip() { return _random(TIPS_MARKED_MANY) }
function getComebackTip() { return _random(TIPS_COMEBACK) }

module.exports = {
  getMarkedManyTip: getMarkedManyTip,
  getComebackTip: getComebackTip
}
