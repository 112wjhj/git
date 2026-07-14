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
    '今天又向前迈了一步，单词们正在认识你。',
    '坚持的样子真的很酷，明天见。',
    '又一个单词从陌生变成了熟悉，这就是积累的力量。',
    '你今天比昨天多认识了好几个世界。',
    '打卡不是任务，是你给自己的承诺。',
    '学完的每个词，都在未来某个时刻等你用上。',
    '今天的努力，三个月后的你会感谢现在的自己。',
    '不用和别人比，你只需要比昨天的自己多走一步。',
    '单词本越来越薄了，因为你越来越强了。',
    '今天的进度条又涨了一截，继续保持。'
  ],

  // ===== 连续打卡里程碑 =====
  STREAK_MILESTONE: {
    3: [
      '三天了，习惯的种子已经种下。',
      '连续三天，你已经不是在试了，而是在做了。'
    ],
    7: [
      '一周打卡达成！坚持一周的人，能坚持任何事情。',
      '7 天，你的大脑已经开始建立新的神经通路了。'
    ],
    14: [
      '两周！你已经把大多数人甩在了身后。',
      '14 天连续打卡，这不是运气，是意志力。'
    ],
    30: [
      '整整一个月，你做到了大多数人不做不到的事。',
      '30 天打卡，单词已经不是任务，而是日常了。'
    ],
    100: [
      '100 天！你已经是一个真正的长期主义者了。',
      '百日坚持，这个词典里有你的汗水和骄傲。'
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
    '好久不见！单词们想你了，回来继续吧。',
    '休息好了就回来，你的进度还在等你。',
    '断了几天没关系，重要的是你现在回来了。',
    '欢迎回来！坚持不是不停，而是断了还能接上。'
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
