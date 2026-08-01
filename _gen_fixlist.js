const fs = require('fs'), path = require('path')

const bankDir = 'd:/七遍词/cloudBanks'
const examples = JSON.parse(fs.readFileSync(path.join(bankDir, '_common_examples.json'), 'utf-8'))
const exKeys = Object.keys(examples)

// 一词多义检查表
const POLYSEMY = {
  'match': { '火柴': ['火柴'], '比赛': ['比赛','竞赛','赛'], '相配': ['相配','配','匹配','合适'], '对手': ['对手','敌手'] },
  'mine': { '矿': ['矿','开采','地雷'] },
  'race': { '种族': ['种族','人种','民族'], '赛跑': ['赛跑','跑'] },
  'mean': { '卑鄙': ['卑鄙','低劣','刻薄'], '平均': ['平均','中间'] },
  'tire': { '轮胎': ['轮胎','车胎'], '疲劳': ['疲劳','累','厌倦'] },
  'wind': { '缠绕': ['缠','绕','蜿蜒'], '卷曲': ['卷','弯'] },
  'will': { '意志': ['意志','决心','意愿'], '遗嘱': ['遗嘱'] },
  'train': { '火车': ['火车','列车'], '训练': ['训练','培训','锻炼'] },
  'well': { '井': ['井','泉'], '涌出': ['涌','流出'] },
  'book': { '预定': ['预定','预订','预约','订'], '预订': ['预订','预定','预约','订'] },
  'club': { '棍棒': ['棍','棒','球棒'], '梅花': ['梅花','纸牌'] },
  'pound': { '英镑': ['英镑','磅'], '重击': ['重击','猛击','捣'], '兽栏': ['兽栏','栏'] },
  'square': { '平方': ['平方'], '正方形': ['正方形','方形'], '广场': ['广场'] },
  'suit': { '诉讼': ['诉讼','起诉','官司'], '套装': ['套装','西装','衣服'], '适合': ['适合','合适','相称'] },
  'tank': { '坦克': ['坦克'], '槽': ['槽','箱','柜','容器'], '池塘': ['池塘','水池'] },
  'term': { '术语': ['术语','专有名词'], '学期': ['学期'], '期限': ['期限','条款'] },
  'address': { '地址': ['地址','住址'], '演说': ['演说','致辞','讲话','演讲'], '对付': ['对付','处理'] },
  'ring': { '环': ['环','圈','戒指','环形'], '按铃': ['按铃','铃','响'] },
  'spell': { '拼写': ['拼写','拼字'], '符咒': ['符咒','咒语','魅力'], '轮值': ['轮值','轮班'] },
  'tie': { '领带': ['领带','带子'], '系': ['系','绑','拴','打结'], '不分胜负': ['平','不分胜负'] },
  'plant': { '工厂': ['工厂','车间','设备'], '栽种': ['栽种','种植','播种'] },
  'stick': { '棍': ['棍','棒','枝条'], '粘贴': ['粘','贴'], '刺': ['刺','戳','插'] },
  'stone': { '宝石': ['宝石'], '果核': ['果核','核'] },
  'conception': { '怀孕': ['怀孕','受孕'], '概念': ['概念','观念','想法'] },
  'nail': { '指甲': ['指甲'], '钉': ['钉','钉子'] },
  'state': { '国家': ['国家','州'], '说明': ['说明','陈述','规定'] },
  'stage': { '阶段': ['阶段','时期'] },
  'stamp': { '邮票': ['邮票'], '印记': ['印记','标志'], '跺脚': ['跺脚','顿足'] },
  'sign': { '符号': ['符号','标记','记号'], '签名': ['签名','签字'], '征兆': ['征兆','迹象'] },
  'sentence': { '判决': ['判决','宣判','判刑'] },
  'ship': { '运送': ['运送','装船','航运'] },
  'rock': { '摇动': ['摇','晃','摇摆'] },
  'room': { '空间': ['空间','余地','地方'] },
  'wave': { '挥手': ['挥手','挥动'] },
  'watch': { '手表': ['手表','表'] },
  'tone': { '色调': ['色调','光度'] },
}

const banks = ['cet4','cet6','gaokao','ky','ielts','zhongkao','toefl','xiaoxue','b1','b2','c1','c2','xuewei','pets3','pte','taoran','gaozhikao','zhuanshengben','zhuansi','zhuanba','yilin']

const needsFix = {}  // word -> { reasons: [], banks: [] }

for (const b of banks) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(bankDir, b + '.json'), 'utf-8'))
    const ws = d.words || d
    if (!Array.isArray(ws)) continue
    for (const w of ws) {
      if (!w.word) continue
      const key = w.word.toLowerCase().trim()
      const meaning = w.meaning || ''
      if (!needsFix[key]) needsFix[key] = { reasons: [], banks: [], word: w.word, meaning: meaning }
      if (!needsFix[key].banks.includes(b)) needsFix[key].banks.push(b)

      // 1. 缺失
      if (!examples[key]) {
        if (!needsFix[key].reasons.includes('missing')) needsFix[key].reasons.push('missing')
        continue
      }

      // 2. 例句不含该单词（排除格式假阳性）
      const val = examples[key]
      const idx = val.indexOf('|')
      const en = idx > 0 ? val.substring(0, idx).trim() : ''
      const zh = idx > 0 ? val.substring(idx + 1).trim() : ''
      if (en) {
        const re = new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*\\b', 'i')
        if (!re.test(en) && !key.match(/[-(]/)) {
          if (!needsFix[key].reasons.includes('mismatch')) needsFix[key].reasons.push('mismatch')
        }
      }

      // 3. 一词多义不匹配
      if (zh && POLYSEMY[key] && meaning) {
        const checks = POLYSEMY[key]
        for (const mk in checks) {
          if (meaning.indexOf(mk) >= 0) {
            let found = false
            for (let i = 0; i < checks[mk].length; i++) {
              if (zh.indexOf(checks[mk][i]) >= 0) { found = true; break }
            }
            if (!found) {
              if (!needsFix[key].reasons.includes('polysemy')) needsFix[key].reasons.push('polysemy')
              break
            }
          }
        }
      }
    }
  } catch(e) {}
}

// 过滤出需要修复的
const fixList = Object.values(needsFix).filter(x => x.reasons.length > 0)
console.log('需修复单词总数:', fixList.length)
console.log('  missing:', fixList.filter(x => x.reasons.includes('missing')).length)
console.log('  mismatch:', fixList.filter(x => x.reasons.includes('mismatch')).length)
console.log('  polysemy:', fixList.filter(x => x.reasons.includes('polysemy')).length)

// 输出为 JSON 供小程序端批量修复使用
const output = fixList.map(x => ({ word: x.word, meaning: x.meaning, reasons: x.reasons, banks: x.banks }))
fs.writeFileSync('d:/七遍词/_fix_list.json', JSON.stringify(output, null, 2), 'utf-8')
console.log('\n已输出修复清单到 _fix_list.json (' + output.length + ' 条)')
