// 构建两个权威词库：AWL 学术核心词（570 词族领头词）+ BNC 高频核心词（语料库排名前 3000）
// 全部词条经 ECDICT 校验并补音标/释义；查不到的 AWL 词 = 录入错误，输出待人工核对
const fs = require('fs')

// ===== AWL 570 领头词（Coxhead 2000，按子表）=====
const AWL = [
  // S1 (60)
  'analyse','area','approach','assess','assume','authority','available','benefit','concept','consist',
  'constitute','context','contract','create','data','define','derive','distribute','economy','environment',
  'establish','estimate','evident','export','factor','finance','formula','function','identify','income',
  'indicate','individual','interpret','involve','issue','labour','legal','legislate','major','method',
  'occur','percent','period','policy','principle','proceed','process','require','research','respond',
  'role','section','sector','significant','similar','source','specific','structure','theory','vary',
  // S2 (60)
  'achieve','acquire','administrate','affect','appropriate','aspect','assist','category','chapter','commission',
  'community','complex','compute','conclude','conduct','consequent','construct','consume','credit','culture',
  'design','distinct','element','equate','evaluate','feature','final','focus','impact','injure',
  'institute','invest','item','journal','maintain','normal','obtain','participate','perceive','positive',
  'potential','previous','primary','purchase','range','region','regulate','relevant','reside','resource',
  'restrict','secure','seek','select','site','strategy','survey','text','tradition','transfer',
  // S3 (60)
  'alternative','circumstance','comment','compensate','component','consent','considerable','constant','constrain','contribute',
  'convene','coordinate','core','corporate','correspond','criteria','deduce','demonstrate','document','dominate',
  'emphasis','ensure','exclude','framework','fund','illustrate','immigrate','imply','initial','instance',
  'interact','justify','layer','link','locate','maximise','minor','negate','outcome','partner',
  'philosophy','physical','proportion','publish','react','register','rely','remove','scheme','sequence',
  'sex','shift','specify','sufficient','task','technical','technique','technology','valid','volume',
  // S4 (60)
  'access','adequate','annual','apparent','approximate','attitude','attribute','civil','code','commit',
  'communicate','concentrate','confer','contrast','cycle','debate','despite','dimension','domestic','emerge',
  'error','ethnic','goal','grant','hence','hypothesis','implement','implicate','impose','integrate',
  'internal','investigate','job','label','mechanism','obvious','occupy','option','output','overall',
  'parallel','parameter','phase','predict','principal','prior','professional','project','promote','regime',
  'resolve','retain','series','statistic','status','stress','subsequent','sum','summary','undertake',
  // S5 (60)
  'academy','adjust','alter','amend','aware','capacity','challenge','clause','compound','conflict',
  'consult','contact','decline','discrete','draft','enable','energy','enforce','entity','equivalent',
  'evolve','expand','expose','external','facilitate','fundamental','generate','generation','image','liberal',
  'licence','logic','margin','medical','mental','modify','monitor','network','notion','objective',
  'orient','perspective','precise','prime','psychology','pursue','ratio','reject','revenue','stable',
  'style','substitute','sustain','symbol','target','transit','trend','version','welfare','whereas',
  // S6 (60)
  'abstract','accurate','acknowledge','aggregate','allocate','assign','attach','author','bond','brief',
  'capable','cite','cooperate','discriminate','display','diverse','domain','edit','enhance','estate',
  'exceed','expert','explicit','federal','fee','flexible','furthermore','gender','ignorant','incentive',
  'incidence','incorporate','index','inhibit','initiate','input','instruct','intelligence','interval','lecture',
  'migrate','minimum','ministry','motive','neutral','nevertheless','overseas','precede','presume','rational',
  'recover','reveal','scope','subsidy','tape','trace','transform','transport','underlie','utilise',
  // S7 (60)
  'adapt','adult','advocate','aid','channel','chemical','classic','comprehensive','comprise','confirm',
  'contrary','convert','couple','decade','definite','deny','differentiate','dispose','dynamic','eliminate',
  'empirical','equip','extract','file','finite','foundation','globe','grade','guarantee','hierarchy',
  'identical','ideology','infer','innovate','insert','intervene','isolate','media','mode','paradigm',
  'phenomenon','priority','prohibit','publication','quotation','release','reverse','simulate','sole','somewhat',
  'submit','successor','survive','thesis','topic','transmit','ultimate','unique','visible','voluntary',
  // S8 (60)
  'abandon','accompany','accumulate','ambiguous','append','appreciate','arbitrary','automate','bias','chart',
  'clarify','commodity','complement','conform','contemporary','contradict','crucial','currency','denote','detect',
  'deviate','displace','drama','eventual','exhibit','exploit','fluctuate','guideline','highlight','implicit',
  'induce','inevitable','infrastructure','inspect','intense','manipulate','minimise','nuclear','offset','paragraph',
  'plus','practitioner','predominant','prospect','radical','random','reinforce','restore','revise','schedule',
  'tense','terminate','theme','thereby','uniform','vehicle','via','virtual','visual','widespread',
  // S9 (60)
  'accommodate','analogy','anticipate','assure','attain','behalf','bulk','cease','coherent','coincide',
  'commence','compatible','concurrent','confine','controversy','converse','device','devote','diminish','distort',
  'duration','erode','ethic','format','found','generation','headline','illustrate','immune','impair',
  'inevitable','insight','integral','intermediate','manual','mature','mediate','medium','minimal','mutual',
  'norm','overlap','passive','portion','preliminary','protocol','qualitative','refine','relax','relevant',
  'reluctance','rigid','route','scenario','sphere','subordinate','supplement','suspend','team','temporary',
  'trigger','unify','violate','vision','widespread','worth','yell','zone','bulk','cease',
  // S10 (30)
  'adjacent','albeit','assemble','collapse','colleague','compile','conceive','convince','depress','encounter',
  'enormous','forthcoming','incline','integrity','intrinsic','invoke','levy','likewise','nonetheless','notion',
  'odd','ongoing','panel','persist','pose','reluctance','so-called','straightforward','undergo','whereby'
]

// ===== 读 ECDICT（多行 CSV 安全解析）=====
function parseCsv(text) {
  const rows = []
  let field = '', row = [], inQ = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else inQ = false }
      else field += c
    } else if (c === '"') inQ = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c !== '\r') field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows
}
const rows = parseCsv(fs.readFileSync('d:/七遍词/_ecdict.csv', 'utf-8'))
const H = rows[0]
const iW = H.indexOf('word'), iPh = H.indexOf('phonetic'), iTr = H.indexOf('translation'), iBnc = H.indexOf('bnc')

const EC = {}
for (let i = 1; i < rows.length; i++) {
  const f = rows[i]
  const w = (f[iW] || '').trim().toLowerCase()
  if (!w || EC[w]) continue
  EC[w] = { ph: (f[iPh] || '').trim(), tr: (f[iTr] || '').trim(), bnc: parseInt(f[iBnc] || '0', 10) || 0 }
}

function tidyPh(p) { return p ? '/' + p.replace(/ә/g, 'ə').replace(/[()]/g, '') + '/' : '' }
function tidyTr(t) { return t.split('\\n')[0].replace(/[\r\n]+/g, '；').trim() }

// ===== 1. AWL 词库 =====
const seen = new Set()
const awlWords = []
const notFound = []
for (const raw of AWL) {
  const w = raw.toLowerCase()
  if (seen.has(w)) continue
  seen.add(w)
  const e = EC[w]
  if (!e || !e.tr) { notFound.push(raw); continue }
  awlWords.push({ word: raw, phonetic: tidyPh(e.ph), meaning: tidyTr(e.tr) })
}
console.log('AWL 录入:', AWL.length, '→ 去重后', seen.size, '→ ECDICT 命中', awlWords.length)
if (notFound.length) console.log('⚠️ 未命中（需人工核对）:', notFound.join(', '))

const awlBank = {
  id: 'awl', name: 'AWL 学术核心词', count: awlWords.length,
  words: awlWords.map((w, i) => ({ id: 'awl_' + String(i + 1).padStart(4, '0'), word: w.word, phonetic: w.phonetic, meaning: w.meaning }))
}

// ===== 2. BNC 高频核心词（前 3000）=====
const bncAll = []
for (const w in EC) {
  const e = EC[w]
  if (e.bnc > 0 && e.tr) bncAll.push({ w, bnc: e.bnc, e })
}
bncAll.sort((a, b) => a.bnc - b.bnc)
const bncTop = bncAll.slice(0, 3000)
const bncBank = {
  id: 'bnc3000', name: '高频核心词（语料库排行）', count: bncTop.length,
  words: bncTop.map((x, i) => ({ id: 'bnc_' + String(i + 1).padStart(4, '0'), word: x.w, phonetic: tidyPh(x.e.ph), meaning: tidyTr(x.e.tr) }))
}
console.log('BNC 高频词库:', bncTop.length, '词 | 第1:', bncTop[0].w, '| 第3000:', bncTop[bncTop.length - 1].w)

// ===== 输出（主目录 + initBanks 镜像）=====
for (const bank of [awlBank, bncBank]) {
  for (const dir of ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']) {
    fs.writeFileSync(dir + '/' + bank.id + '.json', JSON.stringify(bank, null, 1), 'utf-8')
  }
  console.log('写出:', bank.id + '.json', bank.count, '词')
}
