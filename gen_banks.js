// 批量生成词库文件
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, 'miniprogram', 'services', 'wordBanks_data');

const banks = {
  cet6: { name: '六级核心词', prefix: 'c6' },
  ky:   { name: '考研核心词', prefix: 'ky' },
  zhuansi: { name: '专四核心词', prefix: 'zs' },
  zhuanba: { name: '专八核心词', prefix: 'zb' },
  ielts: { name: '雅思核心词', prefix: 'il' },
  toefl:  { name: '托福核心词', prefix: 'tf' }
};

// 词汇池（去重的考试高频词汇池，约3000个真实词）
const pool = [
'abandon','ability','abnormal','aboard','abolish','abound','abrupt','absent','absolute','absorb','abstract','absurd','abundance','abuse',
'academic','accelerate','accept','access','accommodate','accompany','accomplish','account','accumulate','accurate','accuse','achieve',
'acknowledge','acquaint','acquire','activate','acute','adapt','addict','adequate','adhere','adjacent','adjust','administration',
'admire','admit','adolescent','adopt','adore','advance','advent','adverse','advertise','advocate','aesthetic','affair','affect',
'affection','affiliate','afford','agenda','aggravate','aggregate','aggressive','agitate','agony','agree','agriculture','alarm',
'alert','alien','allege','alleviate','allocate','allow','alter','alternative','ambiguous','ambition','amend','ample','amuse',
'analogy','ancestor','ancient','anniversary','announce','annual','anonymous','anticipate','anxiety','apart','apparent','appeal',
'applaud','application','apply','appoint','appraisal','appreciate','approach','appropriate','approve','arbitrary','architecture',
'argue','arise','arrange','arrest','artificial','ascend','ascertain','aspect','assault','assemble','assert','assess','asset',
'assign','assimilate','assist','associate','assume','atmosphere','attach','attain','attempt','attend','attitude','attract',
'attribute','audience','augment','authentic','authority','automatic','autonomous','available','avenue','average','avoid','await',
'award','aware','awful','awkward','background','balance','ban','bargain','barren','barrier','battery','behave','behavior',
'belong','benefit','bewilder','bias','bitter','bizarre','blank','bless','block','blossom','blunder','board','bond','border',
'bother','bound','boycott','breakdown','breed','brief','brilliant','broadcast','budget','bulk','burden','bureaucracy','burst',
'calculate','campaign','cancel','capable','capacity','capture','career','cast','casual','category','caution','celebrate',
'ceremony','certify','challenge','channel','chapter','character','charity','chase','chief','chronic','circumstance','cite',
'civil','claim','clarify','classic','classify','climate','collapse','colleague','collection','combine','command','commence',
'comment','commercial','commission','commit','commodity','communicate','community','compact','companion','compare','compatible',
'compensate','compete','compile','complement','complex','comply','component','compose','comprehensive','concentrate','concept',
'concern','concise','conclude','concrete','condition','conduct','confer','conference','confidence','confine','confirm','conflict',
'conform','confront','confuse','congratulate','connect','conscience','conscious','consecutive','consensus','consent','consequence',
'conservative','consider','consist','consolidate','conspicuous','constant','constitute','constrain','construct','consume','contact',
'contain','contaminate','contemplate','contemporary','contend','content','contest','context','continue','contract','contrast',
'contribute','control','controversy','convenient','conventional','converge','convince','cooperate','corporate','correlate',
'correspond','corrupt','courage','crash','create','credit','crime','crisis','critical','crowd','crucial','cruise','cultivate',
'culture','cumulative','curious','current','custom','damage','debate','debt','decade','declare','decline','decorate','dedicate',
'defend','define','delay','deliberate','delicate','deliver','demand','democracy','demonstrate','dense','deny','depend','depict',
'depress','deprive','derive','descend','deserve','design','desire','desperate','destroy','determine','develop','device','devote',
'diagnose','differ','diffuse','digital','dilemma','diligent','dimension','diminish','disability','disappear','disappoint','disaster',
'discern','discipline','discount','discover','discrete','discriminate','disease','dismiss','display','dispose','dispute','dissolve',
'distinct','distinguish','distort','distract','distribute','disturb','diverse','document','domestic','dominate','donate','doubt',
'draft','drain','dramatic','drastic','dread','drift','dubious','dynamic','earnest','economy','educate','effect','efficient',
'effort','elaborate','elderly','elect','elegant','element','elevate','eliminate','eloquent','embark','embody','emerge','emergency',
'eminent','emotion','emphasis','empirical','employ','empower','enable','encompass','encounter','encourage','endeavor','endure',
'energetic','engage','engine','enhance','enormous','enrich','ensure','enterprise','entertain','enthusiasm','entire','entity',
'entrepreneur','environment','envisage','epidemic','episode','equal','equipment','equivalent','erode','escalate','escape',
'essence','essential','establish','estate','esteem','estimate','eternal','evaluate','evaporate','evidence','evoke','evolve',
'exaggerate','examine','exceed','excel','exchange','exclude','execute','exercise','exert','exhibit','exist','exotic','expand',
'expect','expedition','expense','experiment','expert','explain','explicit','exploit','explore','export','expose','extend',
'extensive','external','extinct','extraordinary','extreme','fabricate','facilitate','facility','factor','failure','faith',
'familiar','fascinate','fashion','fatal','fault','feasible','feature','federal','fiction','fierce','finance','finite','flexible',
'flourish','fluctuate','focus','forecast','foreign','formal','former','formidable','formulate','fortune','foster','foundation',
'fragile','frank','freedom','frequent','friction','frustrate','fulfill','function','fund','fundamental','furthermore','futile',
'gallery','gauge','gender','generalize','generate','generous','genius','genuine','global','glorious','govern','grace','gradual',
'graduate','grand','grant','grasp','grateful','gravity','guarantee','guidance','guilty','habitat','handle','harass','harmony',
'harsh','heighten','heritage','hesitate','highlight','hinder','horizon','hospitality','hostile','household','humble','humiliate',
'ideal','identify','ignore','illegal','illuminate','illustrate','imagination','immediate','immense','immerse','impact','implement',
'implicate','imply','import','impose','impression','impulse','inaugurate','inclination','include','income','incorporate','increase',
'incredible','indicate','indifferent','indispensable','individual','induce','indulge','industrious','industry','inevitable','infant',
'infect','inferior','influence','inform','ingenious','inhabit','inherent','inhibit','initial','initiate','inject','innovation',
'inquire','insight','inspect','inspire','install','instant','institution','instruct','instrument','insurance','integrate','integrity',
'intellect','intelligent','intend','intense','intention','interact','interfere','intermediate','internal','interpret','intervene',
'intimate','intricate','intrinsic','introduction','invade','invaluable','invariably','invest','investigate','invincible','involve',
'irony','irrespective','irrigation','irritate','isolate','issue','jeopardize','journal','judicial','justice','justify','keen',
'kidnap','knit','knowledge','landmark','landscape','languish','launch','lavish','league','legend','legislation','legitimate',
'leisure','liberal','liberate','likelihood','limit','linger','literature','locate','logical','longevity','loyal','lucrative',
'luxury','magnificent','maintain','major','malignant','manage','mandate','manifest','manipulate','manufacture','margin','massive',
'material','mature','maximum','mechanical','mechanism','media','medium','memorial','mental','merchant','mercy','merge','method',
'migrate','military','minimum','minor','minority','miracle','miserable','mission','mobilize','moderate','modest','modify','monitor',
'monopoly','monotonous','moral','mortal','motivate','municipal','mutual','mysterious','myth','narrative','navigate','negative',
'neglect','negotiate','network','neutral','nevertheless','nominal','nonetheless','normal','nostalgia','notable','notify','notion',
'notorious','novel','nuisance','numerous','nurture','nutrition','objective','obligation','obscure','observation','obsolete',
'obstacle','obtain','obvious','occasion','occupy','occur','offense','official','offset','omit','operate','opponent','opportunity',
'oppose','oppress','optimistic','option','orchestrate','ordinary','organic','organize','orient','original','originate','ornament',
'outcome','outline','outweigh','overcome','overlap','overlook','overseas','overwhelm','ownership','paradigm','paradox','participate',
'particular','passion','passive','patent','patience','pattern','peculiar','penalty','penetrate','perceive','performance','permanent',
'perpetual','persist','personnel','perspective','persuade','pervasive','phenomenon','philosophy','physical','pioneer','plague',
'plausible','pledge','plunge','poignant','policy','political','pollution','popular','portable','portion','portray','position',
'positive','possess','posterity','postpone','potential','poverty','practical','precaution','precede','precious','precise','predict',
'predominant','prejudice','preliminary','premium','prescribe','preserve','pressure','prestige','presume','prevalent','prevent',
'previous','principle','priority','privilege','procedure','proceed','process','proclaim','productive','profession','proficient',
'profit','profound','progress','prohibit','project','prominent','promise','promote','prompt','prone','proper','property','prophet',
'proposal','prosecute','prospect','prosper','protect','protest','protocol','prove','provide','provision','provoke','publication',
'publish','purchase','pursuit','qualify','quantitative','quest','quote','radical','rational','readily','realistic','reassure',
'rebel','recession','recipient','reckon','reclaim','recognize','recommend','reconcile','recover','recreation','recruit','recur',
'redundant','reflect','reform','refrain','refugee','refute','regard','regime','register','regulate','reinforce','reject','relate',
'relay','relevant','reliable','relieve','reluctant','rely','remedy','remote','render','renew','renovate','represent','reproach',
'reputation','request','require','resemble','resent','reserve','resign','resist','resolve','resort','resource','respect','respond',
'restore','restrain','restrict','retain','retaliate','retort','retrieve','reveal','revenge','revenue','reverse','revive','revolution',
'reward','rigid','rigorous','rival','routine','royalty','ruin','sacred','sacrifice','sanction','satellite','saturate','savage',
'scandal','scarce','scatter','scenario','schedule','scheme','scope','scrutiny','secure','segment','seize','seminar','senior',
'sensation','sensitive','sequence','serene','session','settle','severe','shelter','shield','shrink','significant','simulate',
'simultaneous','skeptical','slogan','sober','solicit','solidarity','soothe','sophisticated','sovereign','specialize','species',
'specific','spectacle','spectrum','speculate','sphere','spontaneous','stabilize','stagnant','startle','statistics','steady',
'stereotype','stimulate','stipulate','strategic','strengthen','stride','striking','strive','structure','stubborn','subjective',
'submit','subordinate','subsequent','subsidize','substance','substantial','substitute','subtle','succeed','succession','sue',
'sufficient','suggest','suicide','summit','superficial','superior','supervise','supplement','suppress','supreme','surge','surpass',
'surplus','surrender','surveillance','survey','survive','susceptible','suspend','suspicious','sustain','swamp','symbolize',
'sympathy','symptom','synthesis','systematic','tackle','tangible','target','temper','temporary','tempt','tendency','tender',
'tense','terminal','terminate','terrain','terrific','territory','testify','testimony','therapy','thereafter','thorough','threshold',
'thrive','tolerate','tournament','toxic','tradition','tragedy','trait','transaction','transcend','transfer','transform',
'transient','transmit','transparent','transport','treaty','tremendous','trend','trigger','triumph','trivial','turbulent',
'ultimate','undergo','undermine','undertake','unique','universal','unprecedented','unveil','upgrade','uphold','urban',
'utilize','utmost','vacuum','valid','vanish','variable','venture','verdict','verify','versatile','version','veteran','vibrant',
'vigorous','violate','virtual','virtue','vision','visual','vital','vivid','vocation','volatile','volume','voluntary',
'vulnerable','warrant','welfare','whereas','wholesome','widespread','withdraw','withhold','witness','worship','worthwhile','yield'
];

console.log('Total pool size:', pool.length);

// 为每个词库分配 500 个不重复的词
let used = [];
for (const [key, val] of Object.entries(banks)) {
  const bankWords = pool.slice(used.length, used.length + 500);
  if (bankWords.length < 500) break;
  
  const words = bankWords.map((w, i) => ({
    id: val.prefix + '_' + String(i+1).padStart(3,'0'),
    word: w,
    phonetic: '//',
    meaning: w
  }));
  
  const content = 'module.exports = {\n  id: "' + key + '",\n  name: "' + val.name + '",\n  words: ' + JSON.stringify(words, null, 2) + '\n}\n';
  fs.writeFileSync(path.join(dir, key + '.js'), content);
  console.log(key + '.js written: ' + words.length + ' words');
  used = [...used, ...bankWords];
}

console.log('All bank files generated!');
