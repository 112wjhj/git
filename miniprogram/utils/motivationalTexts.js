/**
 * 激励文案库 — 七遍词
 * ─────────────────────────────
 * 按场景分类存储，getMotivationalText 随机返回一条。
 * ★ 打卡弹窗激励文案已移除（改用 motivation.js），本文件仅保留完成面板 + 召回文案
 */

var MESSAGES = {
  // ===== 学习进度（学完一份/过半/通关） =====
  PROGRESS: {
    PART_DONE: [
      '这份单词拿下了，下一份已经在路上了。',
      '又完成一份，离通关又近了一步。',
      '这份里的单词，以后就是你的了。'
    ],
    HALFWAY: [
      '进度过半！回头看看，你已经走了这么远。',
      '一半了，最难的部分你已经扛过来了。'
    ],
    BANK_COMPLETE: [
      '词库通关！这批单词从此是你的武器库了。',
      '全部完成！你做到了，为自己鼓个掌吧。',
      '从第一个词到最后一个词，你一个都没放弃。'
    ]
  },

  // ===== 召回/鼓励（3天未学习） =====
  COMEBACK: [
    '好久不见！趁有整块时间集中复习一波，找回记忆特别快。',
    '休息了几天？大脑在休息期也在巩固记忆。回来集中学 20 分钟找找感觉。',
    '断了没关系，重要的是你现在回来了。今天抽段时间集中攻克，效率最高。',
    '欢迎回来！之前的进度还在。有整块时间就多学点，突击式背诵留存率很高。'
  ]
}

/**
 * 获取激励文案
 * @param {string} scene - 场景：PROGRESS / COMEBACK
 * @param {object} [params] - 可选参数
 *   - progressType: string  进度类型：PART_DONE / HALFWAY / BANK_COMPLETE（PROGRESS 用）
 * @returns {string} 文案文本
 */
function getMotivationalText(scene, params) {
  params = params || {}

  if (scene === 'PROGRESS') {
    var subType = params.progressType || 'PART_DONE'
    var pool = MESSAGES.PROGRESS[subType] || MESSAGES.PROGRESS.PART_DONE
    return pool[Math.floor(Math.random() * pool.length)]
  }

  var list = MESSAGES[scene]
  if (list && list.length > 0) {
    return list[Math.floor(Math.random() * list.length)]
  }

  return '继续加油！'
}

module.exports = { getMotivationalText, MESSAGES }
