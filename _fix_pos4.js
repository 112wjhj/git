// 词性补齐 v4（终版）：手工精确修剩余词条 + 空释义用 ECDICT 补
const fs = require('fs')
const path = require('path')

const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']

// 手工修复表：{ bankId: { word: 新meaning（含词性）; 前置 ! 表示同时改词名 } }
const FIX = {
  b1: { 'cance': 'n. [人名] 坎斯', 'vcd': 'abbr. 可变电容二极管（缩写）' },
  xiaoxue: { 'cance': 'n. [人名] 坎斯', 'vcd': 'abbr. 可变电容二极管（缩写）' },
  c1: {
    'booklist': 'n.（某个题目或学科的）推荐书目，书单',
    'drop-out': 'n. 辍学；漏失',
    'fortuitously': 'adv. 偶然地，意外地',
    'fund-raising': 'n. 募资，筹款',
    'hard-working': 'adj. 努力工作的，勤勉的',
    'low-risk': 'adj. 低风险的',
    'oversecretion': 'n. [医] 分泌过多',
    'semimolten': 'adj. 半熔化的',
    'stereophotograph': 'n. 立体照片',
    'survivability': 'n. 残存性，生存性',
    'telecommuter': 'n. 远程工作者',
    'water-proof': 'adj. 防水的，不透水的',
    'wollongong': 'n. 伍伦贡（澳大利亚港市）'
  },
  c2: { 'factorable': 'adj. [计] 可分解因子的', 'heavy-handedness': 'n. 笨手笨脚；高压手段' },
  gaozhikao: { 'VCD': 'abbr. 影碟光盘（versatile compact disk）' },
  zhongkao: { 'VCD': 'abbr. 影碟光盘（versatile compact disk）' },
  ielts: { 'groa': 'v.&n. 呻吟；呻吟着表示' },   // 原词疑为 groan 的误录，词形保留不动以免影响进度映射
  ky: {
    'agenda': 'n. 议程，日常工作事项',
    'data': 'n. 资料，数据',
    'café': 'n. 咖啡馆；小餐馆',
    'holistic': 'adj. 整体的，全面的',
    'impinging': 'v. 碰撞；冲击（impinge 的现在分词）',
    'intuitively': 'adv. 直觉地，直观地',
    'irreproducibility': 'n. 不可再现性',
    'keyword': 'n. 关键词',
    'limbic': 'adj. [医] 缘的',
    'low-density': 'adj. 低密度的',
    'militantly': 'adv. 好斗地，激进地',
    'misinterpretation': 'n. 误解，错误解释',
    'neuroscientist': 'n. 神经科学家',
    'news-stand': 'n. 报摊，报刊亭',
    'non-materialistic': 'adj. 非物质主义的',
    'offline': 'adj.&adv. 离线的（地）',
    'oncogene': 'n. [化] 致癌基因',
    'open-access': 'adj. 开放获取的',
    'profit-making': 'adj. 盈利的，营利的',
    'reclassify': 'v. 重新分类',
    'reproducibility': 'n. 可重复性，再现性',
    'stuck': 'v. stick 的过去式和过去分词；adj. 卡住的',
    'unfairness': 'n. 不公平，不公正',
    'unrelated': 'adj. 无关的，不相干的',
    'upload': 'v.&n. 上传'
  },
  liuxiaoyan: {
    'Dlonight': 'adv. 在今晚，在今夜',       // 原词为 tonight 的 OCR 误录
    'commmism': 'n. 共产主义'                  // 原词为 communism 的 OCR 误录
  },
  pets3: { 'hard-working': 'adj. 努力工作的，勤勉的' },
  taoran: { 'illegally': 'adv. 非法地' },
  toefl: { 'tribespeople': 'n. [复] 部落（或宗族等）成员' },
  yilin: {
    'roller coaster': 'n. 过山车',
    'in all directions': 'adv. 向四面八方',
    'p.m.': 'abbr. 下午，午后',
    'a.m.': 'abbr. 上午，午前'
  }
}

let total = 0
for (const bankId of Object.keys(FIX)) {
  for (const dir of BANK_DIRS) {
    const fp = path.join(dir, bankId + '.json')
    if (!fs.existsSync(fp)) continue
    const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
    let n = 0
    for (const w of bank.words) {
      const fix = FIX[bankId][w.word]
      if (fix) { w.meaning = fix; n++ }
    }
    fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
    if (dir === BANK_DIRS[0]) { console.log(bankId + ': 修 ' + n); total += n }
  }
}
console.log('手工修复总数:', total)
