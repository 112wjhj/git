// ★ 第三轮：处理剩余 8 条（英文音标前是"："或"）"或数字等）
const fs = require('fs')

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

// 手工确认这 8 条的正确释义（基于语义判断）
const MANUAL = {
  'bit': 'n.一点儿；少量；小块；比特（二进制位信息单位）',
  'both': 'pron.两者（都），双方（都）adj.两个的',
  'fisherman': 'n.渔夫，捕鱼人',
  'fun': 'n.玩笑，娱乐；有趣的人（或事物）',
  'monkey': 'n.猴子',
  'ocean': 'n.海洋',
  'possible': 'adj.可能的；做得到的；合理的',
  'turkey': 'n.火鸡（肉）'
}

for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  let fixed = 0
  bank.words.forEach(w => {
    if (MANUAL[w.word]) {
      w.meaning = MANUAL[w.word]
      fixed++
    }
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  console.log(p.split('/').pop(), '手工修复:', fixed, '条')
}
