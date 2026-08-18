// ★ 清理释义尾部混入的英文例句 / Unit N 标记 / Lesson 标记
const fs = require('fs')

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

// 手工正确释义（基于语义）
const MANUAL = {
  'fee': 'n.费用；酬金',
  'powerful': 'adj.有权力的，有权势的；有影响的；强有力的',
  'massacre': 'n.屠杀；残杀',
  'lean': 'adj.瘦的；贫瘠的，贫乏的；不景气的；精干的',
  'terrific': 'adj.极好的；绝妙的；巨大的；异乎寻常的',
  'imperative': 'adj.重要紧急的；迫切的；急需处理的',
  'simplify': 'v.简化，使简单化',
  'area': 'n.面积；地区，地域；领域',
  'devil': 'n.魔鬼',
  'napkin': 'n.餐巾；餐巾纸；尿布',
  'sheet': 'n.被单；一张（薄片）；一大片',
  'garage': 'n.车库；修车厂',
  'minus': 'adj.负的；负面的 prep.减去 n.负号，减号',
  'rectangle': 'n.矩形，长方形',
  'saturate': 'v.使湿透，浸透；使充满，使饱和',
  'custody': 'n.监护权；保管权；监护；保管；拘留',
  'them': 'pron.（they的宾格形式）他们；她们；它们',
  'us': 'pron.（we的宾格形式）我们',
  'how': 'adv.（表示方式、方法、状态）怎样，如何；多么',
  'liquor': 'n.烈酒',
  'empirical': 'adj.以经验（或实验）为依据的；经验主义的',
  'humane': 'adj.善良的；仁慈的；人道的',
  'irrational': 'adj.不合理的，失去理性的',
  'bench': 'n.长凳；长椅；法官席位；法官',
  'setting': 'n.环境；背景；挡，级；设定',
  'understanding': 'n.了解，理解（力）；谅解；协议 adj.善解人意的；富有同情心的；体谅人的',
  'feed': 'v.饲养；喂养；养活；进食；灌输；供给 n.饲料',
  'flour': 'n.面粉，粉状物 v.撒面粉',
  'fragile': 'adj.易碎的；脆弱的；虚弱的',
  'paradise': 'n.天堂；乐土；乐园；完美去处',
  'locate': 'v.探明，定位；位于',
  'accordingly': 'adv.相应地；因此，从而',
  'instantaneous': 'adj.立刻的，瞬间的',
  'costly': 'adj.昂贵的，贵重的；花钱多的',
  'depict': 'v.描绘；描写；描述'
}

for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  let fixed = 0
  bank.words.forEach(w => {
    if (MANUAL[w.word]) {
      w.meaning = MANUAL[w.word]
      fixed++
    } else {
      // 自动：在英文例句处截断（大写英文或 Unit/Lesson 前）
      const m = w.meaning || ''
      const re = /\s*(?:Unit\s*\d*|Lesson\s*\d*|[A-Z][a-z]+ [a-z]+ [a-z]+|\b[A-Z][a-z]+[a-z ]*[.!?]?)/g
      // 简化：找第一个大写英文单词出现的位置（在中文后）
      const m2 = m.match(/[A-Z][a-z]+ [a-z]+ [a-z]+ [a-z]+/)
      if (m2) {
        const idx = m.indexOf(m2[0])
        const before = m.slice(0, idx).trim()
        if (before.length > 2 && /[\u4e00-\u9fa5。；，、]$/.test(before)) {
          w.meaning = before
          fixed++
        }
      } else {
        const unitIdx = m.search(/Unit\s*\d|Lesson\s*\d/)
        if (unitIdx > 0) {
          const before = m.slice(0, unitIdx).trim()
          if (before.length > 2 && /[\u4e00-\u9fa5。；，、]$/.test(before)) {
            w.meaning = before
            fixed++
          }
        }
      }
    }
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  console.log(p.split('/').pop(), '例句清理:', fixed, '条')
}
