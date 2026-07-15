/**
 * 激励文案库 — 七遍词
 * ─────────────────────────────
 * 按场景分类存储，getMotivationalText 随机返回一条。
 *
 * ★ 扩展方法：直接在下方 MESSAGES 对象中对应场景数组里追加文案即可。
 */

var MESSAGES = {
  // ===== 每日打卡完成 =====
  DAILY_CHECKIN: [
    '一次坐下来学完的感觉，比挤牙膏强十倍。你做到了。',
    '集中精力攻下的每个词，都刻在了你的长期记忆里。',
    '深度投入的 30 分钟，胜过浅层浏览 3 小时。这就是你的学习方式。',
    '今天的专注很珍贵。学完的词，去 AI 短文里读读它们在句子里的样子。',
    '打卡完成。你选择了一次性攻克，而不是拖延磨蹭，这很聪明。',
    '单词不是看会的，是练会的。你今天的集中训练，值了。',
    '一次学完一份的爽感，只有坐下来真正投入过的人才知道。',
    '进度条又涨了一截。有整块时间就多学一点，突击式学习效率最高。',
    '今天的努力证明了：集中突击 + 定期复习 = 永久记忆。',
    '你今天深度投入的每一分钟，都在把单词从短期记忆推向长期记忆。'
  ],

  // ===== 连续打卡里程碑 =====
  STREAK_MILESTONE: {
    3: [
      '三天了！集中学 + 定期复习，你已经找到了最有效的节奏。',
      '连续三天，你不是在试探，而是在真正攻克。'
    ],
    7: [
      '一周打卡！你用"间隔重复"在大脑里刻出了记忆轨道，继续加深它。',
      '7 天连续，集中突击的留存率远超你的想象。'
    ],
    14: [
      '两周！你把大多数人半途而废的事做到了。这就是深度投入的力量。',
      '14 天连续，单词正在从短期记忆转为长期记忆。'
    ],
    30: [
      '整整一个月！集中学 + 定期复习，你已经掌握了最科学的记忆方法。',
      '30 天打卡，单词已是你的日常武器。去 AI 短文里用用它们。'
    ],
    100: [
      '100 天！你是真正的长期主义者，每一个词都是你深度投入的证明。',
      '百日坚持，这个词典里有你的专注和汗水。'
    ]
  },

  // ===== 学习进度 =====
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

  // ===== 召回/鼓励 =====
  COMEBACK: [
    '好久不见！趁有整块时间集中复习一波，找回记忆特别快。',
    '休息了几天？大脑在休息期也在巩固记忆。回来集中学 20 分钟找找感觉。',
    '断了没关系，重要的是你现在回来了。今天抽段时间集中攻克，效率最高。',
    '欢迎回来！之前的进度还在。有整块时间就多学点，突击式背诵留存率很高。'
  ],

  // ===== 搭子相关 =====
  BUDDY: [
    '你的搭子也在学，别让 ta 等太久。',
    '一起学的人都在进步，你也不能掉队。',
    '有个搭子一起坚持，这条路就不孤单了。'
  ]
}

/**
 * 获取激励文案
 * @param {string} scene - 场景：DAILY_CHECKIN / STREAK_MILESTONE / PROGRESS / COMEBACK / BUDDY
 * @param {object} [params] - 可选参数
 *   - streakDays: number  连续天数（STREAK_MILESTONE 用）
 *   - progressType: string  进度类型：PART_DONE / HALFWAY / BANK_COMPLETE（PROGRESS 用）
 * @returns {string} 文案文本
 */
function getMotivationalText(scene, params) {
  params = params || {}

  if (scene === 'STREAK_MILESTONE') {
    var days = params.streakDays
    var pool = MESSAGES.STREAK_MILESTONE[days]
    if (pool && pool.length > 0) {
      return pool[Math.floor(Math.random() * pool.length)]
    }
    pool = MESSAGES.DAILY_CHECKIN
    return pool[Math.floor(Math.random() * pool.length)]
  }

  if (scene === 'PROGRESS') {
    var subType = params.progressType || 'PART_DONE'
    pool = MESSAGES.PROGRESS[subType] || MESSAGES.PROGRESS.PART_DONE
    return pool[Math.floor(Math.random() * pool.length)]
  }

  var list = MESSAGES[scene]
  if (list && list.length > 0) {
    return list[Math.floor(Math.random() * list.length)]
  }

  return '继续加油！'
}

module.exports = { getMotivationalText, MESSAGES }
