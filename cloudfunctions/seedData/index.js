const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

/**
 * 导入示例词库 + 50 个 CET4 高频词
 * 在小程序云开发控制台直接调用此云函数即可
 */
exports.main = async () => {
  try {
    // 1. 创建词库
    const bankRes = await db.collection('word_banks').add({
      data: {
        name: 'CET4 示例',
        description: '大学英语四级高频词（示例 50 词）',
        totalWords: 50,
        createdAt: db.serverDate()
      }
    })
    const bankId = bankRes._id

    // 2. 导入单词
    const words = getSampleWords(bankId)
    const batchSize = 20
    for (let i = 0; i < words.length; i += batchSize) {
      const batch = words.slice(i, i + batchSize)
      const tasks = batch.map(w => db.collection('words').add({ data: w }))
      await Promise.all(tasks)
    }

    // 3. 更新词库的 totalWords
    await db.collection('word_banks').doc(bankId).update({
      data: { totalWords: words.length }
    })

    return {
      code: 0,
      message: `导入成功：词库 ${bankId}，共 ${words.length} 个单词`
    }
  } catch (err) {
    return { code: -1, message: err.message }
  }
}

function getSampleWords(bankId) {
  const raw = [
    ['abandon', '/əˈbændən/', '放弃', '遗弃'],
    ['absorb', '/əbˈzɔːrb/', '吸收', '吸引'],
    ['access', '/ˈækses/', '通道', '接近'],
    ['achieve', '/əˈtʃiːv/', '实现', '达到'],
    ['acquire', '/əˈkwaɪər/', '获得', '学到'],
    ['adapt', '/əˈdæpt/', '适应', '改编'],
    ['adequate', '/ˈædɪkwət/', '足够的', '适当的'],
    ['adjust', '/əˈdʒʌst/', '调整', '适应'],
    ['admire', '/ədˈmaɪər/', '钦佩', '欣赏'],
    ['adopt', '/əˈdɒpt/', '采用', '收养'],
    ['adverse', '/ədˈvɜːrs/', '不利的', '相反的'],
    ['affect', '/əˈfekt/', '影响', '感动'],
    ['aggregate', '/ˈæɡrɪɡət/', '合计', '集合'],
    ['allocate', '/ˈæləkeɪt/', '分配', '拨出'],
    ['alternative', '/ɔːlˈtɜːrnətɪv/', '替代的', '选择'],
    ['ambitious', '/æmˈbɪʃəs/', '有雄心的', '野心勃勃的'],
    ['analyze', '/ˈænəlaɪz/', '分析', '解析'],
    ['annual', '/ˈænjuəl/', '每年的', '年度的'],
    ['apparent', '/əˈpærənt/', '明显的', '表面上的'],
    ['appreciate', '/əˈpriːʃieɪt/', '感激', '欣赏'],
    ['approach', '/əˈproʊtʃ/', '接近', '方法'],
    ['appropriate', '/əˈproʊpriət/', '适当的', '合适的'],
    ['approve', '/əˈpruːv/', '批准', '赞成'],
    ['arise', '/əˈraɪz/', '出现', '产生'],
    ['assign', '/əˈsaɪn/', '分配', '指定'],
    ['assist', '/əˈsɪst/', '帮助', '协助'],
    ['assume', '/əˈsuːm/', '假设', '承担'],
    ['attach', '/əˈtætʃ/', '附上', '连接'],
    ['attempt', '/əˈtempt/', '尝试', '企图'],
    ['attract', '/əˈtrækt/', '吸引', '引起'],
    ['authority', '/əˈθɔːrəti/', '权威', '当局'],
    ['available', '/əˈveɪləbl/', '可用的', '有效的'],
    ['balance', '/ˈbæləns/', '平衡', '余额'],
    ['barrier', '/ˈbæriər/', '障碍', '屏障'],
    ['benefit', '/ˈbenɪfɪt/', '利益', '受益'],
    ['budget', '/ˈbʌdʒɪt/', '预算', '预算的'],
    ['capable', '/ˈkeɪpəbl/', '有能力的', '能干的'],
    ['category', '/ˈkætəɡɔːri/', '类别', '种类'],
    ['challenge', '/ˈtʃælɪndʒ/', '挑战', '质疑'],
    ['character', '/ˈkærəktər/', '性格', '特征'],
    ['circumstance', '/ˈsɜːrkəmstæns/', '环境', '情况'],
    ['collapse', '/kəˈlæps/', '崩溃', '倒塌'],
    ['combine', '/kəmˈbaɪn/', '结合', '联合'],
    ['comment', '/ˈkɒment/', '评论', '注释'],
    ['commit', '/kəˈmɪt/', '犯（罪）', '承诺'],
    ['communicate', '/kəˈmjuːnɪkeɪt/', '交流', '传播'],
    ['comparison', '/kəmˈpærɪsn/', '比较', '对照'],
    ['compete', '/kəmˈpiːt/', '竞争', '比赛'],
    ['complex', '/kəmˈpleks/', '复杂的', '综合的'],
    ['concentrate', '/ˈkɒnsəntreɪt/', '集中', '专注'],
  ]

  return raw.map(([word, phonetic, def1, def2], index) => ({
    bankId,
    word,
    phonetic,
    definitions: [def1, def2],
    index,
    createdAt: db.serverDate()
  }))
}
