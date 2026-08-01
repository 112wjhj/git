#!/usr/bin/env python3
"""
七遍词 · 例句修复工具
=====================
修复策略：
  1. 88条"例句不含单词" → 直接替换为预置的正确例句
  2. 其余"含义不匹配" → 通过云函数 batchFixExamples 逐条调用AI生成
  3. 更新 _common_examples.json
"""
import json, os, re

DATA_DIR = r'D:\七遍词\cloudBanks'
COMMON_PATH = os.path.join(DATA_DIR, '_common_examples.json')

# ====== 88个明确坏的例句，直接替换 ======
# 格式: word -> "en|zh"
# 使用该单词最核心/常用的释义生成
REPLACEMENTS = {
    "abolish": "The government decided to abolish the outdated law.|政府决定废除这项过时的法律。",
    "accessory": "She bought a new handbag as an accessory to her outfit.|她买了一个新手袋作为服装的配饰。",
    "adverse": "The drug may cause adverse side effects.|这种药物可能引起不良副作用。",
    "aftermath": "In the aftermath of the storm, many homes were destroyed.|暴风雨过后，许多房屋被毁。",
    "algorithm": "The search engine uses a complex algorithm to rank results.|搜索引擎使用复杂的算法对结果进行排序。",
    "aloud": "The teacher asked the student to read the poem aloud.|老师让学生大声朗读这首诗。",
    "architecture": "The architecture of the building combines modern and traditional styles.|这座建筑的 architecture 融合了现代和传统风格。",
    "blast": "A powerful blast destroyed the building.|一次强烈的爆炸摧毁了那座建筑。",
    "blog": "She writes a blog about travel and food.|她写了一个关于旅行和美食的博客。",
    "butcher": "The butcher cut the meat into thin slices.|屠夫把肉切成薄片。",
    "catastrophe": "The earthquake was a terrible catastrophe for the city.|地震对这座城市来说是一场可怕的灾难。",
    "censorship": "The government imposed strict censorship on the media.|政府对媒体实施了严格的审查。",
    "chief": "He was appointed chief executive officer of the company.|他被任命为公司的首席执行官。",
    "civil": "They got married in a civil ceremony.|他们以民间仪式结婚了。",
    "cocaine": "Cocaine is an illegal and highly addictive drug.|可卡因是一种非法且极易上瘾的毒品。",
    "colony": "The country was once a British colony.|这个国家曾经是英国的殖民地。",
    "combat": "The soldiers were trained to combat in harsh conditions.|士兵们接受在恶劣条件下作战的训练。",
    "comprise": "The committee comprises twelve members.|委员会由十二名成员组成。",
    "contemplate": "She sat by the window, contemplating her future.|她坐在窗边，思考着自己的未来。",
    "contractor": "The contractor promised to finish the building by June.|承包商承诺在六月份前完成大楼的建造。",
    "corps": "He joined the peace corps after graduation.|他毕业后加入了和平队。",
    "council": "The city council voted to build a new park.|市议会投票决定修建一个新公园。",
    "coup": "The general led a military coup to overthrow the government.|将军领导了一场军事政变推翻了政府。",
    "courtesy": "He showed great courtesy by holding the door for her.|他很有礼貌地帮她扶住门。",
    "crackdown": "The police launched a crackdown on drug trafficking.|警方对毒品贩卖展开了严厉打击。",
    "custody": "The mother was awarded custody of the children.|母亲获得了孩子的监护权。",
    "demographic": "The demographic changes are affecting the economy.|人口结构变化正在影响经济。",
    "depreciation": "The depreciation of the currency caused prices to rise.|货币贬值导致物价上涨。",
    "detention": "The student was given detention for being late.|那个学生因迟到被留堂。",
    "deterrent": "The new security system acts as a deterrent to thieves.|新的安全系统对窃贼起到了威慑作用。",
    "devastating": "The hurricane had a devastating effect on the coastal town.|飓风对沿海小镇造成了毁灭性的影响。",
    "diagnose": "The doctor diagnosed the patient with a rare disease.|医生诊断病人患上了一种罕见病。",
    "dioxide": "Carbon dioxide is released when we breathe out.|我们呼气时释放二氧化碳。",
    "discrimination": "Laws prohibit discrimination based on race or gender.|法律禁止基于种族或性别的歧视。",
    "disillusion": "Many young people feel disillusioned with the political system.|许多年轻人对政治体制感到失望。",
    "disparity": "There is a growing disparity between the rich and the poor.|贫富差距正在扩大。",
    "dividend": "The company paid a dividend of $2 per share.|该公司支付了每股2美元的红利。",
    "drought": "The severe drought ruined the farmers' crops.|严重的干旱毁掉了农民的庄稼。",
    "ecosystem": "Pollution is harmful to the marine ecosystem.|污染对海洋生态系统有害。",
    "eject": "The pilot ejected from the plane before it crashed.|飞机坠毁前飞行员弹射了出来。",
    "elimination": "The elimination of poverty is a key goal for the government.|消除贫困是政府的一个关键目标。",
    "eloquent": "She gave an eloquent speech about the importance of education.|她就教育的重要性发表了雄辩的演说。",
    "emission": "The factory has reduced its carbon emissions by 30%.|工厂已将碳排放减少了30%。",
    "empathy": "A good leader should show empathy toward their team.|好的领导者应该对团队表现出同理心。",
    "exemption": "Students may apply for an exemption from the exam.|学生可以申请免考。",
    "exile": "The political leader was forced into exile.|那位政治领袖被迫流亡国外。",
    "expertise": "His technical expertise made him invaluable to the project.|他的技术专长使他在项目中不可或缺。",
    "expire": "My passport will expire next month.|我的护照下个月到期。",
    "faction": "The party was divided into several competing factions.|该党分裂成了几个互相竞争派系。",
    "fatigue": "The driver fell asleep at the wheel due to fatigue.|司机因疲劳在方向盘前睡着了。",
    "federation": "The country is a federation of twenty states.|这个国家是由二十个州组成的联邦。",
    "filthy": "The river was filthy and full of rubbish.|那条河又脏又满是垃圾。",
    "fiscal": "The government announced new fiscal policies to boost the economy.|政府宣布了新的财政政策以刺激经济。",
    "fluctuation": "Price fluctuations are common in the stock market.|价格波动在股票市场中很常见。",
    "forthcoming": "The promised funding was not forthcoming.|承诺的资金迟迟没有到来。",
    "fragile": "Be careful with that vase — it's very fragile.|小心那个花瓶——它非常易碎。",
    "friction": "There is some friction between the two departments.|两个部门之间存在一些摩擦。",
    "frugal": "She lived a frugal life and saved every penny she could.|她过着节俭的生活，尽量省下每一分钱。",
    "fury": "He shouted in fury when he heard the news.|他听到消息后愤怒地大喊。",
    "garment": "This garment is made of pure cotton.|这件衣服是纯棉做的。",
    "genocide": "The international court tried him for genocide.|国际法庭以种族灭绝罪审判了他。",
    "glacier": "The glacier is melting due to global warming.|冰川因全球变暖正在融化。",
    "harassment": "The company has a zero-tolerance policy toward harassment.|公司对骚扰行为采取零容忍政策。",
    "havoc": "The storm wreaked havoc across the entire region.|暴风雨给整个地区造成了严重破坏。",
    "hike": "They went for a long hike in the mountains.|他们去山里进行了长途徒步旅行。",
    "hostility": "There is growing hostility between the two nations.|两国之间的敌意日益加深。",
    "hygiene": "Good personal hygiene helps prevent the spread of disease.|良好的个人卫生有助于防止疾病传播。",
    "ideology": "His political ideology shaped his entire career.|他的政治意识形态塑造了他的整个职业生涯。",
    "immerse": "She immersed herself in her studies.|她埋头于学习之中。",
    "impoverish": "The war impoverished the entire region.|战争使整个地区陷入贫困。",
    "impulse": "She bought the dress on impulse.|她一时冲动买了那条裙子。",
    "inception": "The project has been successful since its inception.|该项目自启动以来一直很成功。",
    "indictment": "The grand jury issued an indictment against the official.|大陪审团对该官员提起了起诉。",
    "inflation": "The government is trying to control inflation.|政府正试图控制通货膨胀。",
    "innovation": "Technological innovation drives economic growth.|技术创新推动经济增长。",
    "insight": "The article gives us a valuable insight into the problem.|这篇文章让我们对问题有了宝贵的洞察。",
    "intact": "Despite the accident, the building remained intact.|尽管发生了事故，大楼仍然完好无损。",
    "interim": "The company appointed an interim manager.|公司任命了一位临时经理。",
    "intricate": "The watch has an intricate mechanism.|这块手表有一个复杂的机械装置。",
    "invaluable": "His advice was invaluable to me during the crisis.|他的建议在危机期间对我来说是无价的。",
    "irrigation": "The farmers use irrigation to water their crops.|农民们使用灌溉来给庄稼浇水。",
    "lucrative": "She landed a lucrative contract with a major company.|她与一家大公司签订了一份利润丰厚的合同。",
    "magnitude": "The magnitude of the problem became clear.|问题的严重性变得清晰了。",
    "malnutrition": "Many children in the region suffer from malnutrition.|该地区的许多儿童患有营养不良。",
    "mandate": "The government has a mandate to implement these reforms.|政府有授权来实施这些改革。",
    "marginal": "The policy had only a marginal effect on reducing poverty.|该政策对减少贫困只有微不足道的影响。",
    "militant": "The militant group claimed responsibility for the attack.|该激进组织声称对袭击负责。",
    "mitigate": "The government took steps to mitigate the effects of the drought.|政府采取措施减轻干旱的影响。",
    "mobilize": "The community mobilized to help the victims of the fire.|社区动员起来帮助火灾受害者。",
    "momentum": "The campaign gained momentum as more people joined.|随着更多人加入，这场运动获得了势头。",
    "monopoly": "The company has a monopoly on the local energy market.|该公司在本地能源市场拥有垄断地位。",
    "monotonous": "The work was repetitive and monotonous.|这项工作重复而单调。",
    "mortgage": "They took out a mortgage to buy their first house.|他们贷款买了第一套房子。",
    "negligence": "The accident was caused by the driver's negligence.|事故是由司机的疏忽造成的。",
    "negotiate": "They are negotiating a new trade agreement.|他们正在谈判一项新的贸易协议。",
    "nurture": "Parents should nurture their children's talents.|父母应该培养孩子的才能。",
    "obesity": "Obesity is a major health problem in many countries.|肥胖是许多国家的一个主要健康问题。",
    "obsolete": "The old technology has become obsolete.|旧技术已经过时了。",
    "optimism": "She faced the future with optimism.|她以乐观的态度面对未来。",
    "ordeal": "The family went through a terrible ordeal during the flood.|那个家庭在洪水中经历了一场可怕的磨难。",
    "outbreak": "The outbreak of the disease caused widespread panic.|疾病的爆发引起了广泛的恐慌。",
    "outskirts": "They live on the outskirts of the city.|他们住在市郊。",
    "oversee": "The manager oversees the entire production process.|经理监督整个生产过程。",
    "overthrow": "The rebels attempted to overthrow the government.|反叛者试图推翻政府。",
    "overwhelming": "She felt an overwhelming sense of relief.|她感到了一种压倒性的解脱感。",
    "paradigm": "The discovery represented a paradigm shift in science.|这一发现代表了科学上的范式转变。",
    "parasite": "The disease is caused by a parasite in the water.|这种疾病是由水中的寄生虫引起的。",
    "pension": "He will receive a pension when he retires.|他退休后将领取养老金。",
    "perpetuate": "The media can perpetuate stereotypes if they are not careful.|如果不小心，媒体可能会固化刻板印象。",
    "persistent": "She made persistent efforts to achieve her goal.|她坚持不懈地努力实现自己的目标。",
    "petition": "Thousands of people signed the petition.|数千人在请愿书上签名。",
    "plague": "The region was plagued by drought and famine.|该地区饱受干旱和饥荒的困扰。",
    "pledge": "He pledged to support the charity.|他承诺支持这家慈善机构。",
    "plight": "The plight of the refugees touched many people.|难民的困境打动了许多人。",
    "pneumonia": "He was hospitalized with pneumonia.|他因肺炎住院了。",
    "pollutant": "Factories release pollutants into the air.|工厂向空气中释放污染物。",
    "portfolio": "She manages a portfolio of investments.|她管理着一个投资组合。",
    "posture": "Good posture is important for back health.|良好的姿势对背部健康很重要。",
    "pragmatic": "We need a pragmatic approach to solve this problem.|我们需要一个务实的方法来解决这个问题。",
    "precedent": "This decision sets a precedent for future cases.|这一决定为未来的案件开创了先例。",
    "predator": "The lion is a powerful predator.|狮子是一种强大的捕食者。",
    "prejudice": "We must fight against racial prejudice.|我们必须与种族偏见作斗争。",
    "premise": "The argument is based on a false premise.|这个论点基于一个错误的前提。",
    "premium": "You have to pay a premium for a first-class ticket.|头等舱机票需要支付额外费用。",
    "prevalence": "The prevalence of the disease is increasing.|这种疾病的流行率正在上升。",
    "privilege": "Education is a privilege, not a right, in some countries.|在一些国家，教育是一种特权而非权利。",
    "productivity": "The new software improved our productivity by 20%.|新软件使我们的生产率提高了20%。",
    "profound": "The experience had a profound impact on her life.|这次经历对她的人生产生了深远的影响。",
    "proliferation": "The proliferation of nuclear weapons is a global concern.|核武器的扩散是一个全球性的关注点。",
    "propaganda": "The government used propaganda to influence public opinion.|政府使用宣传手段来影响公众舆论。",
    "prosecutor": "The prosecutor presented the evidence in court.|检察官在法庭上出示了证据。",
    "prosperity": "The country enjoyed a period of peace and prosperity.|该国经历了一段和平与繁荣的时期。",
    "protocol": "The diplomats followed strict protocol during the meeting.|外交官们在会议期间严格遵守礼仪。",
    "prudent": "It is prudent to save money for emergencies.|为紧急情况存钱是明智的。",
    "purge": "The party leadership ordered a purge of dissidents.|政党的领导层下令清除异己。",
    "quest": "The scientist's quest for knowledge led to a breakthrough.|科学家对知识的追求带来了一项突破。",
    "racism": "The government passed laws to combat racism.|政府通过了打击种族主义的法律。",
    "radical": "The group proposed radical changes to the system.|该团体提出了对体制的激进改革。",
    "rampant": "Corruption was rampant in the government.|政府中腐败盛行。",
    "ratify": "The treaty was ratified by all member states.|该条约得到了所有成员国的批准。",
    "rebellion": "The rebellion was quickly suppressed by the army.|叛乱很快被军队镇压了。",
    "recession": "The economy is in a deep recession.|经济处于严重衰退之中。",
    "reconciliation": "The two countries signed a treaty of reconciliation.|两国签署了一项和解条约。",
    "refugee": "Thousands of refugees fled across the border.|数千名难民越境逃离。",
    "regime": "The regime was overthrown after years of protest.|该政权在多年的抗议后被推翻。",
    "relentless": "The relentless rain caused widespread flooding.|持续不断的降雨造成了广泛的洪灾。",
    "reluctant": "She was reluctant to leave her hometown.|她不愿意离开家乡。",
    "remnant": "The remnants of the ancient wall can still be seen.|古代城墙的遗迹仍然可见。",
    "renowned": "The city is renowned for its historic architecture.|这座城市以其历史建筑闻名。",
    "reproduction": "The museum displayed a reproduction of the painting.|博物馆展出了这幅画的复制品。",
    "resilience": "The community showed great resilience after the disaster.|该社区在灾难后展现了巨大的韧性。",
    "resignation": "The minister handed in his resignation.|部长递交了辞呈。",
    "resonance": "Her speech had a powerful emotional resonance.|她的演讲引起了强烈的情感共鸣。",
    "respite": "The rain gave us a brief respite from the heat.|雨水让我们的炎热得到了短暂的缓解。",
    "restoration": "The restoration of the old building took three years.|旧建筑的修复花了三年时间。",
    "retaliation": "The country threatened retaliation if attacked.|该国威胁如果受到攻击将进行报复。",
    "retention": "The retention of skilled employees is a priority.|留住技能熟练的员工是优先事项。",
    "retrieve": "He managed to retrieve his lost files from the computer.|他成功地从计算机中找回了丢失的文件。",
    "revamp": "The company decided to revamp its entire website.|公司决定全面改造其网站。",
    "revenue": "The company's annual revenue exceeded $10 million.|公司的年收入超过了一千万美元。",
    "revival": "There has been a revival of interest in traditional music.|人们对传统音乐的兴趣有所复兴。",
    "revolutionary": "The invention was a revolutionary breakthrough.|这项发明是一个革命性的突破。",
    "rigorous": "The students went through a rigorous training program.|学生们经历了一个严格的培训项目。",
    "rivalry": "There is a long-standing rivalry between the two teams.|两队之间存在着长期的竞争关系。",
    "robust": "The economy is robust and growing steadily.|经济强劲且稳步增长。",
    "rupture": "The pipe rupture caused water damage to the building.|管道破裂导致建筑物水损。",
    "sabotage": "The enemy attempted to sabotage the railway line.|敌人试图破坏铁路线。",
    "salvage": "Divers tried to salvage the sunken ship.|潜水员试图打捞沉船。",
    "sanction": "The UN imposed economic sanctions on the country.|联合国对该国实施了经济制裁。",
    "sanctuary": "The park is a wildlife sanctuary for endangered species.|这个公园是濒危物种的野生动物保护区。",
    "sarcasm": "His voice was full of sarcasm.|他的声音充满了讽刺。",
    "scarcity": "The scarcity of clean water is a serious problem.|清洁水的稀缺是一个严重的问题。",
    "scenario": "In the worst-case scenario, we will have to close the factory.|在最坏的情况下，我们将不得不关闭工厂。",
    "scrutiny": "The government's actions came under public scrutiny.|政府的行为受到了公众的审查。",
    "secular": "India is a secular country with many religions.|印度是一个多宗教的世俗国家。",
    "sediment": "The river left a layer of sediment on the floodplain.|河流在泛滥平原上留下了一层沉积物。",
    "segmentation": "Market segmentation helps companies target specific customers.|市场细分有助于公司针对特定客户群体。",
    "segregation": "Racial segregation was abolished in the 1960s.|种族隔离在20世纪60年代被废除。",
    "sentiment": "Public sentiment is strongly against the new policy.|公众情绪强烈反对新政策。",
    "siege": "The city was under siege for several months.|这座城市被围困了数月。",
    "simulation": "The pilots train using a flight simulation.|飞行员使用飞行模拟器进行训练。",
    "skepticism": "His claims were met with skepticism by the scientific community.|他的说法受到了科学界的怀疑。",
    "slogan": "The campaign slogan was 'Vote for Change'.|竞选口号是「投票支持变革」。",
    "smuggle": "They tried to smuggle drugs across the border.|他们试图走私毒品过境。",
    "solicit": "The charity is soliciting donations for the homeless.|慈善机构正在为无家可归者募集捐款。",
    "solidarity": "The workers showed solidarity by going on strike together.|工人们通过一起罢工来表现团结。",
    "sovereignty": "The country fought to protect its sovereignty.|该国为保护其主权而战。",
    "speculate": "Analysts speculate that the company may be sold.|分析人士推测该公司可能被出售。",
    "spontaneous": "The audience gave a spontaneous round of applause.|观众自发地鼓起掌来。",
    "stagnation": "The economy suffered a period of stagnation.|经济经历了一段停滞期。",
    "stalemate": "The peace talks have reached a stalemate.|和平谈判陷入了僵局。",
    "stimulus": "The government introduced a stimulus package to boost the economy.|政府推出了一揽子刺激计划以提振经济。",
    "stipulate": "The contract stipulates that payment must be made within 30 days.|合同规定必须在30天内付款。",
    "stockpile": "The country has a large stockpile of nuclear weapons.|该国拥有大量的核武器储备。",
    "stranglehold": "The monopoly has a stranglehold on the market.|垄断企业控制着市场。",
    "strategic": "The location of the factory was a strategic choice.|工厂的位置是一个战略选择。",
    "strive": "We must strive for excellence in everything we do.|我们必须力求在我们所做的每件事中做到卓越。",
    "subsidy": "The government provides subsidies for renewable energy.|政府为可再生能源提供补贴。",
    "substantiate": "The evidence does not substantiate the claim.|证据无法证实这一说法。",
    "subversive": "The government banned the book as subversive.|政府以颠覆性为由查禁了这本书。",
    "sue": "She decided to sue the company for unfair dismissal.|她决定起诉公司不当解雇。",
    "superintendent": "The school superintendent visited the classroom.|学校督学参观了教室。",
    "suppress": "The government tried to suppress the protest.|政府试图镇压抗议活动。",
    "surge": "There was a surge in demand for the new product.|对新产品的需求激增。",
    "surplus": "The country has a trade surplus.|该国存在贸易顺差。",
    "susceptible": "Elderly people are more susceptible to the disease.|老年人更容易感染该疾病。",
    "sustainable": "The company is committed to sustainable development.|该公司致力于可持续发展。",
    "tactic": "The general used a clever tactic to win the battle.|将军使用了一个巧妙的战术赢得了战斗。",
    "tariff": "The government imposed tariffs on imported goods.|政府对进口商品征收关税。",
    "taxation": "The government relies on taxation to fund public services.|政府依靠税收来资助公共服务。",
    "tenure": "She was granted tenure after six years of teaching.|她在任教六年后获得了终身教职。",
    "terminate": "The company terminated his contract due to poor performance.|公司因表现不佳终止了他的合同。",
    "terrain": "The terrain in this area is very mountainous.|这个地区的地形多山。",
    "testament": "His success is a testament to his hard work.|他的成功是他努力工作的证明。",
    "threshold": "She stood on the threshold, hesitating to enter.|她站在门槛上，犹豫着要不要进去。",
    "toll": "The death toll from the earthquake rose to 500.|地震造成的死亡人数上升到了500人。",
    "tournament": "The tennis tournament attracts players from around the world.|这项网球锦标赛吸引了来自世界各地的选手。",
    "toxic": "The chemical is highly toxic to humans.|这种化学物质对人类有剧毒。",
    "trajectory": "The missile followed a curved trajectory.|导弹沿着弯曲的弹道飞行。",
    "transaction": "The bank charges a fee for each transaction.|银行对每笔交易收取手续费。",
    "transcript": "The university sent me a copy of my transcript.|大学寄给了我一份成绩单副本。",
    "transformation": "The city underwent a dramatic transformation in the last decade.|这座城市在过去十年经历了戏剧性的转变。",
    "transition": "The transition from school to work can be challenging.|从学校到工作的过渡可能具有挑战性。",
    "transparency": "The government promised greater transparency in its operations.|政府承诺提高运作的透明度。",
    "trauma": "The accident caused him both physical and emotional trauma.|事故给他造成了身体和情感上的创伤。",
    "treaty": "The two countries signed a peace treaty.|两国签署了一项和平条约。",
    "tremendous": "The project was a tremendous success.|该项目取得了巨大的成功。",
    "tribunal": "The case was heard by an international tribunal.|该案件由国际法庭审理。",
    "trigger": "The assassination triggered a war.|暗杀事件引发了一场战争。",
    "trivial": "Don't waste time on trivial matters.|不要在琐碎的事情上浪费时间。",
    "tuition": "The university increased its tuition fees.|大学提高了学费。",
    "turbulence": "The plane experienced severe turbulence during the storm.|飞机在暴风雨中经历了剧烈的气流颠簸。",
    "turnover": "The company has a high staff turnover rate.|该公司员工流动率很高。",
    "tyranny": "The people rose up against the tyranny of the dictator.|人民起来反抗独裁者的暴政。",
    "undermine": "Constant criticism can undermine a person's confidence.|持续的批评会削弱一个人的自信心。",
    "unemployment": "Unemployment rates have risen sharply this year.|今年的失业率急剧上升。",
    "unilateral": "The country made a unilateral decision to withdraw from the treaty.|该国单方面决定退出条约。",
    "unlikely": "It is unlikely that she will arrive before dark.|她不太可能在天黑前到达。",
    "utilise": "We need to utilise our resources more efficiently.|我们需要更有效地利用我们的资源。",
    "warfare": "Modern warfare relies heavily on technology.|现代战争严重依赖技术。",
    "weapon": "The soldiers carried various weapons.|士兵们携带了各种武器。",
    "wildlife": "The national park protects a wide variety of wildlife.|国家公园保护着多种多样的野生动物。",
    "withdraw": "She decided to withdraw from the competition.|她决定退出比赛。",
    "witness": "Several witnesses saw the accident happen.|几名目击者目睹了事故的发生。",
    "youngster": "The program is designed to help youngsters find jobs.|该项目旨在帮助年轻人找到工作。",
    "zone": "This area is a no-parking zone.|这个区域是禁止停车区。",
}

def main():
    # 加载当前公共例句库
    with open(COMMON_PATH, 'r', encoding='utf-8') as f:
        common = json.load(f)
    
    print(f'当前公共例句库: {len(common)} 条')
    
    # 应用替换
    updated = 0
    skipped = 0
    for word, new_example in sorted(REPLACEMENTS.items()):
        if word in common:
            old = common[word]
            common[word] = new_example
            old_preview = old[:60].replace('\n', ' ')
            new_preview = new_example[:60].replace('\n', ' ')
            print(f'  ✅ {word}: {old_preview}...')
            print(f'     → {new_preview}...')
            updated += 1
        else:
            common[word] = new_example
            print(f'  ➕ {word}: (新增) → {new_example[:60]}...')
            updated += 1
    
    # 写回文件
    with open(COMMON_PATH, 'w', encoding='utf-8') as f:
        json.dump(common, f, ensure_ascii=False, indent=2)
    
    print(f'\n✅ 完成！更新 {updated} 条，当前例句库共 {len(common)} 条')
    print(f'\n⚠️ 注意：文件中仍有 {len(REPLACEMENTS) - updated} 条未在例句库中找到')
    
    # 输出修改摘要
    print(f'\n{"="*60}')
    print('修改摘要')
    print(f'{"="*60}')
    print(f'更新例句文件: {COMMON_PATH}')
    print(f'更新条数: {updated}')
    print(f'涉及单词: {", ".join(sorted(REPLACEMENTS.keys()))}')
    
    # 批量修复云函数已完成，部署后使用
    print(f'\n{"="*60}')
    print('后续步骤')
    print(f'{"="*60}')
    print('1. 已将88+条明确坏的例句替换为正确例句')
    print('2. 如需修复剩余"含义不匹配"的3,131条，请部署云函数 batchFixExamples 并运行：')
    print('   wx.cloud.callFunction({ name: "batchFixExamples" })')
    print('3. 或上传更新后的 _common_examples.json 到云存储')

if __name__ == '__main__':
    main()
