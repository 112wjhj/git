// 刘晓艳词库错词/错义修复（按词条 ID 精确定位，不影响学习进度映射）
const fs = require('fs')

const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']

// { id: [新词名, 新释义] } — 词名不变则新词名填空串
const FIX = {
  // ===== 词名 OCR 错误（改词名）=====
  'lxy_0202': ['absent', 'adj. 缺席的；不（存）在的；心不在焉的'],
  'lxy_0335': ['note', 'v. 注意到；意识到；察觉到'],
  'lxy_0645': ['pull', 'v. 拉；拽；拖；拔出；n. 拉；拽；引力；影响'],
  'lxy_1752': ['guilt', 'n. 罪行；内疚'],
  'lxy_2160': ['fax', 'n.&v. 传真（机）'],
  'lxy_2174': ['find', 'v. 发现；找到；n. 发现物；调查结果；裁决'],
  'lxy_2349': ['just', 'adv. 正好地；刚才；只不过'],
  'lxy_2719': ['role', 'n. 角色；作用'],
  'lxy_2930': ['so', 'adv. 如此；因此'],
  'lxy_2984': ['open', 'v. 打开；（使）展开；展示'],
  'lxy_3120': ['zinc', 'n. 锌'],
  'lxy_3727': ['balloon', 'n. 气球；v. 乘坐气球；膨胀'],
  'lxy_4049': ['his', 'pron. （he 的物主代词）他的（所有物）'],
  'lxy_4113': ['know', 'v. 知道，了解；n. 知识，学识'],
  'lxy_4139': ['loose', 'adj. （宽）松的；不精确的；自由的，散漫的'],
  'lxy_4245': ['cop', 'n. 警察'],
  'lxy_4252': ['post', 'v. 张贴；公布；邮寄；n. 柱；邮政；职位'],
  'lxy_4448': ['tone', 'n. 腔调，语气；色调；风格'],
  'lxy_4537': ['mill', 'n. 磨粉机；磨坊；作坊，工厂'],
  // ===== 释义粘连/错字（词名正确，只修释义）=====
  'lxy_2132': ['', 'n. 结尾，结局'],
  'lxy_2355': ['', 'n. 幼儿园，学前班'],
  'lxy_2694': ['', 'v.&n. 遗憾，后悔，懊悔'],
  'lxy_2926': ['', 'num. 一千'],
  'lxy_1803': ['', 'adv. 无论如何；反正；而且'],
  'lxy_3062': ['', 'pron.&adv. 无论什么；一点儿都（不）'],
  'lxy_2546': ['', 'prep. 到…之上；朝，向'],
  'lxy_2107': ['', 'prep. 在…期间'],
  'lxy_3398': ['', 'n. 邮轮；班机；衬里'],
  'lxy_3615': ['', 'v.&n. 蹒跚；踌躇'],
  'lxy_3782': ['', 'n. 食堂；小卖部；水壶']
}

for (const dir of BANK_DIRS) {
  const fp = dir + '/liuxiaoyan.json'
  const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
  let n = 0
  for (const w of bank.words) {
    const fix = FIX[w.id]
    if (!fix) continue
    if (fix[0]) w.word = fix[0]
    w.meaning = fix[1]
    n++
  }
  fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
  console.log(dir.includes('initBanks') ? '镜像' : '主库', '修复', n, '条')
}
console.log('完成')
