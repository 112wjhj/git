/**
 * 七遍记忆时间线（从初次背诵算起）
 *
 * Stage 0: 待学习
 * Stage 1: 第1遍完成（初次背诵，0h）
 * Stage 2: 第2遍完成（立刻复习，0h）
 * Stage 3: 第3遍完成（30分钟后复习，+0.5h）
 * Stage 4: 第4遍完成（12小时后复习，+12h）
 * Stage 5: 第5遍完成（36小时后复习，+36h）
 * Stage 6: 第6遍完成（84小时后复习，+84h）
 * Stage 7: 第7遍完成（168小时后复习，+168h）→ 已掌握 ✓
 *
 * ★ 所有数据按 bankId 分 key 存储，多词库进度互不覆盖
 */
// ===== 旧版全局 key（用于一次性数据迁移）=====
const OLD_KEYS = {
  STUDY_PLAN: 'qb_study_plan',
  PROGRESS: 'qb_progress',
  UNKNOWN_WORDS: 'qb_unknown_words'
}

// ===== 新版按词库分 key =====
const KEYS = {
  STUDY_PLAN: 'qb_study_plan_',
  PROGRESS: 'qb_progress_',
  UNKNOWN_WORDS: 'qb_unknown_words_',
  HARD_WORDS: 'qb_hard_words_',        // ★ 难词本（按 part 区分）
  BANK_PREFIX: 'qb_bank_',
  MAKEUP_DAYS: 'qb_makeup_days',
  CURRENT_BANK: 'qb_current_bank'  // ★ 当前选中词库持久化
}

// ★ 词库读写统一走 bankStorage（大词库自动分块，突破单 key 1MB 上限）
var bankStorage = require('../utils/bankStorage')
// ★ 每日确定性洗牌（乱序轨用：份内顺序每天刷新，同一天内稳定）
var dailyShuffle = require('../utils/dailyShuffle')

// ===== 当前活跃词库 =====
let _currentBankId = ''

function get(key) { try { const r = wx.getStorageSync(key); return r ? JSON.parse(r) : null } catch (e) { return null } }
/**
 * ★ 写入数据 — 改用 storageCleaner.safeSet（写入前自动检查空间）
 *   核心数据 silent:false，写入失败时弹 Toast 提示用户清理
 */
function set(key, d) {
  try {
    var storageCleaner = require('../utils/storageCleaner')
    var res = storageCleaner.safeSet(key, JSON.stringify(d), { silent: false })
    if (!res.ok) {
      console.error('[dataManager] 写入失败:', key, res.error)
      // ★ P0 数据安全：失败必须向上抛出，让调用方（saveProgress/saveStudyPlan 等）的
      //   try/catch 重试逻辑（_tryClearSpaceAndRetry / _emergencyCleanup）真正生效，
      //   避免存储满时进度/生词静默丢失
      throw new Error(res.error || '存储写入失败')
    }
  } catch (e) {
    console.error('[dataManager] 写入失败:', key, e.message || e)
    throw e
  }
}
function remove(key) { try { wx.removeStorageSync(key) } catch (e) {} }

/* =========================================================================
 * ★ 学习轨道（顺序轨 / 乱序轨）—— 同一词库的两套独立进度
 * -------------------------------------------------------------------------
 * 背景：用户反馈「只记住了单词出现在哪个位置，没真正记住单词本身」。
 * 方案：同一词库提供两条学习轨道，进度完全独立，可互相对照：
 *   顺序轨 = 词库 id 本身（cet4）        —— 现有行为，零改动
 *   乱序轨 = 词库 id + '@r'（cet4@r）    —— 新增，份划分与顺序轨一致，
 *                                          每份内部顺序按「当天日期」重新洗牌，
 *                                          跨天自动换新顺序（破解位置记忆）
 *
 * ★ 关键设计：resolveId()
 *   数据层所有按 bankId 的读写都先过 resolveId ——
 *   「该词库当前选的是哪条轨道」由 qb_track_mode_<baseId> 决定，
 *   因此**现有的 70+ 处调用（getProgress / getUnknownWords / 复习…）无需改动**
 *   就会自动落在当前轨道上；而 getCurrentBankId() 仍返回基础 id，
 *   词库元信息（分包映射、样式、会员权益、AI 内容）不受影响。
 * ========================================================================= */
var TRACK_SEP = '@r'                      // 乱序轨 id 后缀
var KEYS_TRACK_MODE = 'qb_track_mode_'    // 每词库的轨道偏好：'seq' | 'rnd'

/** 是否为轨道 id（乱序轨） */
function isShuffleTrack(id) {
  return !!id && String(id).indexOf(TRACK_SEP) > 0
}
/** 轨道 id → 基础词库 id（cet4@r → cet4） */
function baseBankId(id) {
  var s = String(id || '')
  var i = s.indexOf(TRACK_SEP)
  return i > 0 ? s.slice(0, i) : s
}
/** 基础 id + 模式 → 轨道 id */
function trackIdOf(baseId, mode) {
  return mode === 'rnd' ? String(baseId) + TRACK_SEP : String(baseId)
}
/** 读取某词库的轨道偏好（默认顺序轨） */
function getTrackMode(bankId) {
  var base = baseBankId(bankId)
  if (!base) return 'seq'
  try { return wx.getStorageSync(KEYS_TRACK_MODE + base) === 'rnd' ? 'rnd' : 'seq' } catch (e) { return 'seq' }
}
/** 设置某词库的轨道偏好 */
function setTrackMode(bankId, mode) {
  var base = baseBankId(bankId)
  if (!base) return
  try { wx.setStorageSync(KEYS_TRACK_MODE + base, mode === 'rnd' ? 'rnd' : 'seq') } catch (e) {}
}
/**
 * ★ 数据层统一入口：把「词库 id」解析成「实际读写用的轨道 id」
 *   - 已经是轨道 id（cet4@r）→ 原样返回
 *   - 该词库当前处于乱序模式 → 返回 cet4@r
 *   - 否则返回 cet4（顺序轨，原有行为）
 */
function resolveId(bankId) {
  var id = bankId || _currentBankId
  if (!id) return ''
  if (isShuffleTrack(id)) return id
  if (getTrackMode(id) !== 'rnd') return id
  // ★ 防御：偏好是乱序、但乱序轨数据不存在（被存储清理 / 备份恢复不完整）时
  //   回落到顺序轨，避免 getStudyPlan() 返回 null 导致"学习计划凭空消失"
  return get(KEYS.STUDY_PLAN + id + TRACK_SEP) ? (id + TRACK_SEP) : id
}
/** 当前实际读写使用的轨道 id（学习页续学点等需要显式 id 的地方用） */
function getCurrentTrackId() { return resolveId(_currentBankId) }
/** 当前词库是否处于乱序轨 */
function isCurrentTrackShuffle() { return isShuffleTrack(resolveId(_currentBankId)) }
/** 某词库是否已创建乱序轨 */
function hasShuffleTrack(bankId) {
  var base = baseBankId(bankId)
  return !!base && !!get(KEYS.STUDY_PLAN + base + TRACK_SEP)
}
/** 取「轨道 id」对应的基础词库的本地词表缓存（乱序轨与顺序轨共用同一份词表数据） */
function _bankWordsOf(id) {
  try { return bankStorage.readBank(baseBankId(id) || id) } catch (e) { return null }
}
/**
 * ★ 直接按「轨道 id」读进度（不做 resolveId）
 *   供跨轨道遍历使用：getAllStudyPlans(true) 会同时返回 cet4 与 cet4@r，
 *   若再用 getProgress(cet4) 会被解析成乱序轨 → 同一条进度被统计两次。
 */
function _progressRaw(id) {
  if (!id) return {}
  try { return bankStorage.readChunked(KEYS.PROGRESS + id) || {} } catch (e) { return {} }
}

// ===== 一次性数据迁移：旧全局 key → 新按词库 key =====
function migrateOldData() {
  const migrated = wx.getStorageSync('qb_migrated_v2')
  if (migrated) return

  const oldPlan = get(OLD_KEYS.STUDY_PLAN)
  const oldProgress = get(OLD_KEYS.PROGRESS)
  const oldWords = get(OLD_KEYS.UNKNOWN_WORDS)

  if (!oldPlan || !oldPlan.bankId) {
    wx.setStorageSync('qb_migrated_v2', true)
    return
  }

  const bankId = oldPlan.bankId
  console.log('[dataManager] 迁移旧数据 → bankId:', bankId)

  set(KEYS.STUDY_PLAN + bankId, oldPlan)
  set(KEYS.PROGRESS + bankId, oldProgress || {})
  set(KEYS.UNKNOWN_WORDS + bankId, oldWords || [])

  remove(OLD_KEYS.STUDY_PLAN)
  remove(OLD_KEYS.PROGRESS)
  remove(OLD_KEYS.UNKNOWN_WORDS)

  wx.setStorageSync('qb_migrated_v2', true)
}

// 启动时执行一次
try { migrateOldData() } catch (e) {}

// ===== 当前词库管理 =====

/**
 * 设置当前活跃词库，持久化到本地存储并异步同步到云端
 * ★ 修复间歇性丢失根源：之前 _currentBankId 是纯内存变量，
 *   不持久化不云同步 → 换设备后丢失词库选择。
 *
 * @param {string} bankId — 词库 ID
 * @param {string} [bankName] — 词库名称（可选，用于云端恢复时显示友好名称）
 */
function setCurrentBankId(bankId, bankName) {
  // ★ 学习轨道：外部可能传入轨道 id（cet4@r）——统一归一化成基础 id 存入内存/持久化，
  //   同时把轨道偏好落盘。这样 getCurrentBankId() 始终返回基础 id，
  //   词库元信息（分包映射/样式/会员权益/AI 内容）不受影响；
  //   而数据层会通过 resolveId() 自动落到当前轨道上。
  const rawId = bankId || ''
  const base = baseBankId(rawId)
  if (isShuffleTrack(rawId)) setTrackMode(base, 'rnd')
  console.log('[dataManager] setCurrentBankId:', rawId, '→ base:', base,
    'track:', getTrackMode(base), 'name:', bankName || '(未传)')
  _currentBankId = base

  // ★ 持久化到 localStorage（杀进程不丢失）
  // ★ qb_current_bank 是轻量元数据：set() 现在失败会 throw，这里主动兜底——
  //   1) getCurrentBankId 有 study_plan 遍历兜底，可自动恢复当前词库
  //   2) 避免元数据写入失败劫持 saveStudyPlan 等调用方的清理重试流程
  try {
    const now = Date.now()
    set(KEYS.CURRENT_BANK, {
      bankId: _currentBankId,
      bankName: bankName || '',
      updatedAt: now
    })
  } catch (e) {
    console.warn('[dataManager] 当前词库元数据写入失败（可恢复）:', e.message || e)
  }
}

/**
 * 获取当前词库 ID。
 *
 * ★ 优先级：
 *   1. 内存变量（最快）
 *   2. localStorage qb_current_bank（用户显式选择，持久化）
 *   3. 遍历 study plan keys（旧数据兼容——无 qb_current_bank 的历史用户）
 *
 * 解决热重载、分享链接直达 study/review 等场景下 _currentBankId 丢失问题。
 */
function getCurrentBankId() {
  if (_currentBankId) return _currentBankId

  // ★ 优先从专用 key 恢复（用户选择过的词库）
  const saved = get(KEYS.CURRENT_BANK)
  if (saved && saved.bankId) {
    _currentBankId = saved.bankId
    console.log('[dataManager] 从 qb_current_bank 恢复 bankId:', _currentBankId)
    return _currentBankId
  }

  // ★ 兜底：从 study plan keys 推断（历史用户的旧数据）
  try {
    const keys = wx.getStorageInfoSync().keys || []
    for (const k of keys) {
      if (k.startsWith(KEYS.STUDY_PLAN)) {
        const bankId = k.substring(KEYS.STUDY_PLAN.length)
        if (bankId) {
          console.log('[dataManager] 从 study plan 推断 bankId:', bankId)
          _currentBankId = bankId
          // ★ 同时写入 qb_current_bank，下次就不需要遍历了
          set(KEYS.CURRENT_BANK, { bankId, bankName: '', updatedAt: Date.now() })
          return bankId
        }
      }
    }
  } catch (e) { /* 静默降级 */ }
  console.warn('[dataManager] getCurrentBankId 返回空字符串，无可用词库')
  return ''
}

/** 调试用：打印当前所有 storage key 状态 */
function debugStorageState() {
  try {
    const keys = wx.getStorageInfoSync().keys || []
    const bankKeys = keys.filter(k => k.startsWith('qb_'))
    console.log('[dataManager debug] storage keys:', JSON.stringify(bankKeys))
    for (const k of bankKeys) {
      try {
        const val = wx.getStorageSync(k)
        const parsed = val ? JSON.parse(val) : val
        const summary = typeof parsed === 'object'
          ? (Array.isArray(parsed) ? `Array(${parsed.length})` : `Object{keys:${Object.keys(parsed).length}}`)
          : typeof parsed
        console.log(`[dataManager debug]   ${k}: ${summary}`)
      } catch (e) { console.log(`[dataManager debug]   ${k}: parse error`) }
    }
  } catch (e) { console.log('[dataManager debug] 读取 storage 失败') }
}

// ===== 学习计划 =====
function getStudyPlan(bankId) {
  const id = resolveId(bankId)
  return id ? get(KEYS.STUDY_PLAN + id) : null
}
/** ★ 内部：把学习计划写到指定轨道 id（带空间清理重试），不切换当前词库 */
function _setPlan(id, plan) {
  try {
    set(KEYS.STUDY_PLAN + id, plan)
  } catch (e) {
    console.error('[dataManager] ❌ 学习计划保存失败:', id, e.message || e)
    _emergencyCleanup()
    try { set(KEYS.STUDY_PLAN + id, plan) } catch (e2) { console.error('[dataManager] ❌ 清理后仍无法保存学习计划:', id) }
  }
}
function saveStudyPlan(plan) {
  if (!plan || !plan.bankId) return
  // ★ 学习轨道：把计划的 bankId 归一成「实际写入的轨道 id」，
  //   避免出现「计划写进顺序轨、进度写进乱序轨」的错位
  //   （如 exam 页重建计划时传的是基础 id，但当前处于乱序轨）
  const id = resolveId(plan.bankId)
  if (!id) return
  plan.bankId = id
  // 乱序轨保留「乱序·」前缀，便于在 UI / 日志里区分两条轨道
  if (isShuffleTrack(id) && plan.bankName && plan.bankName.indexOf('乱序·') !== 0) {
    plan.bankName = '乱序·' + plan.bankName
  }
  setCurrentBankId(id, plan.bankName)
  plan.updatedAt = Date.now()
  _setPlan(id, plan)
}
/** 清掉某词库两条轨道的学习页续学点 */
function _clearStudySavePoints(base) {
  try {
    const keys = wx.getStorageInfoSync().keys || []
    const p1 = 'qb_study_save_' + base + '_'
    const p2 = 'qb_study_save_' + base + TRACK_SEP + '_'
    for (const k of keys) {
      if (k.indexOf(p1) === 0 || k.indexOf(p2) === 0) wx.removeStorageSync(k)
    }
  } catch (e) {}
}
/**
 * 删除学习计划（含学习数据）。
 * ★ 学习轨道：传入基础 id 时，顺序轨与乱序轨一起清掉 —— 用户视角就是"删除这个词库"
 */
function removeStudyPlan(bankId) {
  const base = baseBankId(bankId || _currentBankId)
  if (!base) return
  const ids = [base, base + TRACK_SEP]
  for (const id of ids) {
    remove(KEYS.STUDY_PLAN + id)
    bankStorage.removeChunked(KEYS.PROGRESS + id)   // ★ P1-5：进度可能分块存储，用 removeChunked 清理主 key + 全部分块
    remove(KEYS.UNKNOWN_WORDS + id)
    remove(KEYS.HARD_WORDS + id)   // ★ 清理难词本
  }
  remove(KEYS_TRACK_MODE + base)
  _clearStudySavePoints(base)
  bankStorage.removeBank(base)     // ★ 删除词库数据（含分块），确保重新下载最新释义
  // ★ 清除当前词库记录（如果删除的就是当前词库）
  const cur = get(KEYS.CURRENT_BANK)
  if (cur && baseBankId(cur.bankId) === base) {
    remove(KEYS.CURRENT_BANK)
    _currentBankId = ''
  }
}

/**
 * 获取所有词库的学习计划
 * ★ 学习轨道：默认**不**把乱序轨当成独立词库返回（UI 里它是同一词库的一个开关）；
 *   打卡/趋势等跨词库统计需要连轨道一起算时传 includeTracks=true。
 */
function getAllStudyPlans(includeTracks) {
  try {
    const res = []
    const allKeys = wx.getStorageInfoSync().keys || []
    const prefix = KEYS.STUDY_PLAN
    for (const k of allKeys) {
      if (k.startsWith(prefix)) {
        const bankId = k.substring(prefix.length)
        if (!bankId) continue
        if (!includeTracks && isShuffleTrack(bankId)) continue   // ★ 乱序轨不单独出现
        const plan = get(k)
        if (plan) res.push({ bankId, plan })
      }
    }
    return res
  } catch (e) { return [] }
}

// ===== 单词进度 =====
function getProgress(bankId) {
  const id = resolveId(bankId)
  if (!id) return {}
  // ★ P1-5 修复：大词库进度可能超单 key 1MB（专八 12197 词学到 6000+ 后必超限），
  //   改走 bankStorage 分块读写（readChunked 兼容旧单 key 格式，超 950KB 自动分块）
  try {
    const p = bankStorage.readChunked(KEYS.PROGRESS + id)
    return p || {}
  } catch (e) {
    return {}
  }
}
/** ★ 返回某词库所有标记词（progress[wordId].marked===true）的单词面字符串数组。用于语境未掌握词池初始播种（增量同步标记词）。 */
function getMarkedWords(bankId) {
  const id = resolveId(bankId)
  if (!id) return []
  const progress = getProgress(id) || {}
  const wordMap = {}
  try {
    const bank = _bankWordsOf(id)
    if (bank && bank.words) bank.words.forEach(w => { if (w && w.id) wordMap[w.id] = w })
  } catch (e) {}
  const list = []
  for (const wordId in progress) {
    const wp = progress[wordId]
    if (wp && wp.marked) {
      const wobj = wordMap[wordId]
      const word = (wobj && wobj.word) ? wobj.word : wordId
      list.push(word)
    }
  }
  return list
}
function saveProgress(p, bankId) {
  const id = resolveId(bankId)
  if (!id) return

  // ★ 确保有学习进度的词才有 modifiedAt（词级合并的时间基准）
  //    未学词（stage=0 且无任何复习日期）不加 modifiedAt，防止空进度覆盖云端真实数据
  const now = Date.now()
  for (const wordId of Object.keys(p)) {
    const wp = p[wordId]
    if (!wp) continue
    if (!wp.modifiedAt) {
      // ★ 只有 stage>0 / 有学习痕迹 / **被标记过（难词本 marked、我认识的词 known）** 才设 modifiedAt。
      //   marked/known 也是用户主动操作，必须带上时间戳；否则词级合并会把它当"空条目"，
      //   表现为"词表标记完，退出再进来标记就没了"。
      const hasStudyData = (wp.stage > 0) || wp.firstStudyAt || wp.lastReviewedAt ||
                           wp.marked || wp.known
      if (hasStudyData) {
        wp.modifiedAt = wp.lastReviewedAt || wp.firstStudyAt || wp.markedAt || now
      }
      // stage=0 且无任何痕迹 → 不设 modifiedAt（保持 0）
    }
  }

  // ★ 关键：先保存进度本身（最高优先级）
  //   P1-5 修复：改走 bankStorage.writeChunked —— 超 950KB 自动分块存储，
  //   彻底解决大词库（专八/COCA/托福）进度超单 key 1MB 永远写不进的问题。
  try {
    bankStorage.writeChunked(KEYS.PROGRESS + id, p)
  } catch (e) {
    console.error('[dataManager] ❌ 进度保存失败（Storage 满）:', id, e.message || e)
    // ★ 即使写入失败，也不能丢内存中的进度——尝试清理后重试
    _tryClearSpaceAndRetry(id, p)
    return
  }
}

/**
 * ★ 紧急清理 Storage 空间后重试进度保存
 */
function _tryClearSpaceAndRetry(bankId, progress) {
  console.warn('[dataManager] 🧹 尝试清理 Storage 空间...')
  const freed = _emergencyCleanup()
  console.log('[dataManager] 清理完成，释放:', freed, 'KB')
  if (freed > 100) {
    try {
      bankStorage.writeChunked(KEYS.PROGRESS + bankId, progress)
      console.log('[dataManager] ✅ 清理后进度保存成功:', bankId)
    } catch (e2) {
      console.error('[dataManager] ❌ 清理后仍无法保存:', bankId)
    }
  }
}

/**
 * ★ 紧急清理 Storage：删除可重建的冗余数据
 * @returns {number} 释放的 KB 数
 */
function _emergencyCleanup() {
  let freedKB = 0
  try {
    const info = wx.getStorageInfoSync()
    const beforeKB = info.currentSize || 0
    const keys = info.keys || []

    // ★ 按优先级清理：
    // 1. 旧版全局 key（迁移完成后不再需要）
    const oldKeys = ['qb_study_plan', 'qb_progress', 'qb_unknown_words']
    for (const k of oldKeys) {
      if (keys.includes(k)) {
        try {
          const size = (wx.getStorageSync(k) || '').length
          wx.removeStorageSync(k)
          freedKB += Math.round(size / 1024)
        } catch (e) {}
      }
    }

    // 2. 学习保存点（session 恢复用，可重建）
    for (const k of keys) {
      if (k.startsWith('qb_study_save_') || k.startsWith('qb_review_progress_')) {
        try {
          const size = (wx.getStorageSync(k) || '').length
          wx.removeStorageSync(k)
          freedKB += Math.round(size / 1024)
        } catch (e) {}
      }
    }

    // 3. 大词库的 unknownWords（可从 qb_bank_* 重建）
    const curCleanBank = getCurrentBankId() || ''
    for (const k of keys) {
      if (k.startsWith('qb_unknown_words_')) {
        const bankId = k.substring('qb_unknown_words_'.length)
        // ★ 修复：保护当前正在学习的词库——删除其生词本会打断进行中的学习流，
        //    且重建后可能丢失「标记/筛选」上下文，故跳过当前词库
        // ★ 学习轨道：按基础 id 比较，避免把当前词库的乱序轨生词本误删
        //   （乱序轨的 part 划分与顺序轨一致，被删后重建会错位）
        if (baseBankId(bankId) === baseBankId(curCleanBank)) continue
        // ★ 保留小词库，只清理大词库
        const LARGE_BANKS = ['ielts', 'toefl', 'cet4', 'cet6', 'ky', 'zhuansi', 'gaokao', 'zhuanba', 'zhuanshengben']
        if (LARGE_BANKS.includes(baseBankId(bankId))) {
          try {
            const size = (wx.getStorageSync(k) || '').length
            wx.removeStorageSync(k)
            freedKB += Math.round(size / 1024)
          } catch (e) {}
        }
      }
    }

    console.log('[dataManager] 🧹 紧急清理完成:', freedKB, 'KB (前:', beforeKB, 'KB)')
  } catch (e) {
    console.warn('[dataManager] 🧹 清理异常:', e.message || e)
  }
  return freedKB
}
/**
 * 获取轻量进度：仅包含 stage > 0（已学过）的词
 * 用于云端同步，避免 3500 词的进度对象超过 512KB 上限
 */
/**
 * 获取轻量进度：仅包含 stage > 0（已学过）的词
 *
 * ★ v2 compact 格式：使用 s/f/n/l/p/m 短键名
 *   减少每词体积 ~40%（~170B → ~100B）
 *   用于云端同步，降低大数据量词库超限风险
 *
 * ★ 同时保留全名作为兼容（cloudSync 旧路径仍用全名）
 */
function getProgressLite(bankId) {
  const id = resolveId(bankId)
  if (!id) return {}
  // ★ P1-5：进度可能分块存储，统一走 readChunked
  const prog = bankStorage.readChunked(KEYS.PROGRESS + id) || {}
  const lite = {}
  for (const wid of Object.keys(prog)) {
    const wp = prog[wid]
    // ★ 修复：原来只同步 stage>0 的词 → "只标记、还没开始学"（marked）和
    //   "标为已认识"（known）的词永远上不了云，换设备或恢复后标记就没了。
    if (wp && (wp.stage > 0 || wp.marked || wp.known)) {
      lite[wid] = {
        // 全名（兼容旧同步路径）
        stage: wp.stage,
        firstStudyAt: wp.firstStudyAt,
        nextReviewAt: wp.nextReviewAt,
        lastReviewedAt: wp.lastReviewedAt,
        part: wp.part,
        modifiedAt: wp.modifiedAt || 0,
        // ★ 标记类字段必须一起带上（否则云端不知道这个词被标记过）
        marked: wp.marked || false,
        markedAt: wp.markedAt || 0,
        known: wp.known || false,
        // ★ compact 短名（syncProgress 云函数优先使用）
        s: wp.stage,
        f: wp.firstStudyAt || 0,
        n: wp.nextReviewAt || 0,
        l: wp.lastReviewedAt || 0,
        p: wp.part,
        m: wp.modifiedAt || 0,
        mk: wp.marked ? 1 : 0,
        kn: wp.known ? 1 : 0
      }
    }
  }

  // ★ 诊断：大词库体积告警
  const entryCount = Object.keys(lite).length
  if (entryCount > 2500) {
    const perEntryBytes = entryCount > 0 ? Math.round(JSON.stringify(lite).length / entryCount) : 0
    console.warn('[dataManager] ⚠️ 大词库同步:', id,
      entryCount, '词, 每词约', perEntryBytes, 'B, 总计约',
      Math.round(JSON.stringify(lite).length / 1024), 'KB',
      entryCount > 3000 ? '(可能超过 512KB — 建议使用 syncEngine 分批路径)' : '')
  }

  return lite
}

function getWordProgress(wordId, bankId) {
  const p = getProgress(bankId)
  return p[wordId] || null
}
function updateWordProgress(wordId, d, bankId) {
  const id = resolveId(bankId)
  const p = getProgress(id)
  // ★ 标记修改时间，用于词级合并
  d.modifiedAt = Date.now()
  p[wordId] = { ...p[wordId], ...d }
  saveProgress(p, id)

}

// ===== 未知单词 =====
/** ★ 会话内已自愈过的词库（避免每次读取都重复扫描写回） */
var _enrichChecked = {}

/** ★ 生词本释义懒自愈：本地生词本缺 meaning/phonetic（旧数据 / 备份恢复未补全）时，
 *  从词库缓存 qb_bank_* 补回并写回，覆盖速刷 / 自测 / 复习等所有入口 */
/** 读取「规范顺序」词表（不按日洗牌）—— 供所有内部写操作使用，避免把洗牌结果写回存储 */
function _getUnknownWordsRaw(bankId) {
  const id = resolveId(bankId)
  if (!id) return []
  var words = get(KEYS.UNKNOWN_WORDS + id) || []
  if (words.length > 0 && !_enrichChecked[id]) {
    // ★ 优化：复用 enrichUnknownWords 补全后的数组，省去一次重复 storage 读取
    try {
      var r = enrichUnknownWords(id)
      if (r && r.words) words = r.words
    } catch (e) {}
  }
  return words
}
function getUnknownWords(bankId) {
  const id = resolveId(bankId)
  if (!id) return []
  var words = _getUnknownWordsRaw(id)
  // ★ 乱序轨：份划分保持不动，只把「每份内部」的顺序按当天日期重排。
  //   同一天内顺序稳定（中途退出/切页/复习/统计完全一致），跨天自动换新顺序；
  //   只在读取时计算、不落盘 → 零额外存储、零写入失败风险。
  if (isShuffleTrack(id) && words.length > 0) {
    words = dailyShuffle.shuffleWithinParts(words, dailyShuffle.dayKey() + '|' + id)
  }
  return words
}
function saveUnknownWords(w, bankId) {
  const id = resolveId(bankId)
  if (!id) return
  // ★ set() 失败会 throw：生词本是核心数据，清理后重试一次，避免静默丢失
  try {
    set(KEYS.UNKNOWN_WORDS + id, w)
  } catch (e) {
    console.error('[dataManager] ❌ 生词本保存失败（Storage 满）:', id, e.message || e)
    _emergencyCleanup()
    try { set(KEYS.UNKNOWN_WORDS + id, w) } catch (e2) { console.error('[dataManager] ❌ 清理后仍无法保存生词本:', id) }
  }
}


/** ★ 生词本释义自愈：从词库缓存补回缺失的 meaning/phonetic 并写回
 *  修复旧数据 / 备份恢复未补全导致的速刷、自测、复习缺释义问题 */
function enrichUnknownWords(bankId) {
  var id = resolveId(bankId)
  if (!id) return { fixed: 0 }
  _enrichChecked[id] = true
  var words = get(KEYS.UNKNOWN_WORDS + id) || []   // 直接读 storage，避免与 getUnknownWords 懒自愈互相触发
  if (!words || words.length === 0) return { fixed: 0 }
  var bank = null
  try { bank = _bankWordsOf(id) } catch (e) { return { fixed: 0 } }
  if (!bank || !bank.words || bank.words.length === 0) return { fixed: 0 }
  var map = {}
  for (var i = 0; i < bank.words.length; i++) {
    var bw = bank.words[i]
    if (bw && bw.id) map[bw.id] = bw
  }
  var fixed = 0
  for (var j = 0; j < words.length; j++) {
    var w = words[j]
    if (!w || !w.id) continue
    var src = map[w.id]
    if (!src) continue
    // ★ 优化：用 !w.meaning 同时覆盖 undefined / null / '' 三种空值，确保 null 也能自愈补全
    if (!w.meaning && src.meaning) { w.meaning = src.meaning; fixed++ }
    if (!w.phonetic && src.phonetic) { w.phonetic = src.phonetic; fixed++ }
  }
  if (fixed > 0) {
    try {
      saveUnknownWords(words, id)
      console.log('[dataManager] 生词本释义补全:', id, fixed, '个字段')
    } catch (e) {
      console.warn('[dataManager] 生词本释义补全写回失败（忽略）:', e.message || e)
    }
  }
  // ★ 优化：返回补全后的 words，供 getUnknownWords 直接复用，避免再读一次 storage
  return { fixed: fixed, words: words }
}

// ===== 难词本（与"没印象"标记合并，基于 progress.marked + failCount 判定）=====
/**
 * ★ 难词判定：progress[wordId].marked === true && failCount >= 2
 * 入本：复习页点"不记得"时 marked=true + failCount++，failCount>=2 即为难词
 * 出本：连续 2 次复习点"记得"（consecutivePass>=2）时 marked=false
 * ★ 不再使用独立的 qb_hard_words_ 集合，直接从 progress 查询，避免两套数据不一致
 */

/** 获取指定 part 的难词列表（返回 unknownWords 中符合条件的词条） */
function getHardWords(bankId, part) {
  const id = resolveId(bankId)
  if (!id) return []
  const progress = getProgress(id)
  const unknownWords = getUnknownWords(id) || []
  return unknownWords.filter(function (w) {
    const wp = progress[w.id]
    if (!wp || !wp.marked || !wp.failCount || wp.failCount < 2) return false
    if (part !== undefined && part !== null && wp.part !== part) return false
    return true
  })
}

/** 获取指定 part 的难词总数 */
function getHardWordCount(bankId, part) {
  return getHardWords(bankId, part).length
}

/** 检查某词是否为难词 */
function isHardWord(bankId, part, wordId) {
  const id = resolveId(bankId)
  if (!id) return false
  const progress = getProgress(id)
  const wp = progress[wordId]
  if (!wp || !wp.marked || !wp.failCount || wp.failCount < 2) return false
  if (part !== undefined && part !== null && wp.part !== part) return false
  return true
}

/** ★ 标记难词（设置 marked=true，兼容旧调用） */
function addHardWord(bankId, part, wordId, failCount) {
  const id = resolveId(bankId)
  if (!id) return
  const progress = getProgress(id)
  const wp = progress[wordId]
  if (wp) {
    wp.marked = true
    wp.markedAt = Date.now()
    if (failCount) wp.failCount = failCount
    saveProgress(progress, id)
  } else if (wordId) {
    // ★ 修复：原来没有进度记录时直接静默返回 —— "标记"看起来生效了，其实一个字都没落盘，
    //   退出小程序再进来标记就没了。这里与词表页/学习页保持一致：自动建记录。
    progress[wordId] = { stage: 0, part: part, marked: true, markedAt: Date.now() }
    if (failCount) progress[wordId].failCount = failCount
    saveProgress(progress, id)
  }
}

/** ★ 移出难词本（取消 marked，兼容旧调用） */
function removeHardWord(bankId, part, wordId) {
  const id = resolveId(bankId)
  if (!id) return
  const progress = getProgress(id)
  const wp = progress[wordId]
  if (wp) {
    wp.marked = false
    saveProgress(progress, id)
  }
}




// ===== 今日复习单词（用于极速自测）=====
function getTodayReviewedWords(bankId) {
  const id = resolveId(bankId)
  if (!id) return []
  const progress = getProgress(id)
  const bank = _bankWordsOf(id)
  if (!bank || !bank.words) return []

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const todayEnd = todayStart + 24 * 60 * 60 * 1000 - 1

  return (bank.words || []).filter(w => {
    const wp = progress[w.id]
    if (!wp) return false
    return wp.lastReviewedAt >= todayStart && wp.lastReviewedAt <= todayEnd
  })
}

// ===== 词库 =====
async function getBank(id) { return bankStorage.readBank(id) }
async function saveBank(id, d) {
  // ★ writeBank 失败会 throw：词库数据可重新下载，但尽量清理后重试一次
  // ★ 大词库（>950KB）由 bankStorage 自动分块，突破单 key 1MB 上限
  try {
    bankStorage.writeBank(id, d)
  } catch (e) {
    console.error('[dataManager] ❌ 词库保存失败:', id, e.message || e)
    _emergencyCleanup()
    try { bankStorage.writeBank(id, d) } catch (e2) { console.error('[dataManager] ❌ 清理后仍无法保存词库:', id) }
  }
}

// ===== 七遍阶段定义 =====
const STAGE_NAMES = ['待学习', '第1遍·初次背诵', '第2遍·立刻复习',
  '第3遍·30分钟复习', '第4遍·12小时复习', '第5遍·36小时复习',
  '第6遍·84小时复习', '第7遍·168小时复习 ✓']

const PASS_INTERVALS = {
  3: 12 * 3600 * 1000,
  4: 36 * 3600 * 1000,
  5: 84 * 3600 * 1000,
  6: 168 * 3600 * 1000
}

// ★ 每遍复习的"初次学习后累进时间"（绝对时间轴：第N遍到期 = firstStudyAt + PASS_OFFSETS[N]）
//   第2遍（立刻复习）的 30min 原在 study.js 内联，这里统一收口；第3~6遍与 PASS_INTERVALS 一致
const PASS_OFFSETS = { 2: 30 * 60 * 1000, ...PASS_INTERVALS }

// ★ 学满七遍后不再做统一定时调度：由用户自主选择复习，第 7 遍起不再排期
const MAX_STAGE = 99   // 上限保护，避免异常数据无限增长

const REVIEW_TYPE_MAP = { 2: '30min', 3: '12h', 4: '36h', 5: '84h', 6: '168h' }
const REVIEW_LABELS = { '30min': '30分钟', '12h': '12小时', '36h': '36小时', '84h': '84小时', '168h': '168小时' }

/**
 * ★ 第 stage 遍的"累进间隔"（首次学习后经过多久到期）
 *   仅覆盖七遍教学法时间轴；stage >= 7（学满七遍）返回 0，表示不再排期
 */
function getPassOffset(stage) {
  return stage <= 6 ? (PASS_OFFSETS[stage] || 0) : 0
}

/** ★ 复习类型（间隔族）：第6遍及以后统一 168h，用于跳转复习页 */
function getReviewType(stage) {
  return REVIEW_TYPE_MAP[stage] || (stage >= 6 ? '168h' : '')
}

/** ★ 第 round 遍的显示名；round >= 8 动态生成（如"第8遍·168小时复习"） */
function getRoundLabel(round) {
  if (round >= 1 && round <= 7) return STAGE_NAMES[round] || ('第' + round + '遍')
  if (round > 7) return '第' + round + '遍·168小时复习'
  return STAGE_NAMES[0]
}

/** ★ 是否已学满七遍（进入"自主复习"阶段，不再统一定时调度） */
function isExtraRound(stage) {
  return stage >= 7
}

function calcNextReview(stage, firstStudyAt) {
  // ★ 修复（审计 复习域 S5）：stage 2（第2遍→第3遍）用 PASS_OFFSETS[2]=30min，
  //   原来只查 PASS_INTERVALS（从 stage 3 起）会导致 stage-2 词返回 0 → 被 reviewCalc 修成"立即到期"，
  //   30 分钟复习被提前到当下
  // ★ 学满七遍后不再统一调度 → 没有"下一次"时间
  if (stage >= 7) return 0
  const interval = getPassOffset(stage)
  if (!interval || !firstStudyAt) return 0
  return firstStudyAt + interval
}

/**
 * ★ 滚动式推算下一遍复习时间（修复"拖延后连环衔接"问题，用户反馈：背完这遍立刻无缝开始下一遍）
 * 完成第 curStage 遍（推进到 curStage+1）时调用：
 *   下一遍到期 = max(首次学习时间 + 下一遍累进时间,  实际完成时间 + 两遍间隔差)
 * - 按时复习：与原有"从首次学习算起"的绝对时间轴完全一致，教学法时间表不变
 * - 拖延复习：按实际完成时间给足完整间隔，不再连环赶进度
 * - 提前复习（skipTimeCheck）：取 max 后仍回到绝对时间轴，不会压缩后续遍
 * @param {number} curStage 刚完成的那一遍（如完成第3遍 → curStage=3）
 * @param {number} firstStudyAt 首次学习时间（绝对时间轴基准）
 * @param {number} completedAt 本遍实际完成时间
 */
function calcNextReviewRolling(curStage, firstStudyAt, completedAt) {
  const nextOffset = getPassOffset(curStage + 1)
  // ★ 学满七遍后不再统一调度：完成第7遍（curStage>=6）后返回 0，由用户自主复习
  if (!nextOffset) return 0
  const now = completedAt || Date.now()
  const t0 = firstStudyAt || now
  const curOffset = getPassOffset(curStage) || 0
  const gap = nextOffset - curOffset
  return Math.max(t0 + nextOffset, now + gap)
}

// ===== 统计（支持指定 bankId）=====
function getStats(bankId) {
  return _statsOf(resolveId(bankId))
}
/**
 * ★ 内部：直接按「轨道 id」统计（不经过 resolveId）
 *   用于 getStats（当前轨道）与 getTrackOverview（两条轨道对照）
 */
function _statsOf(id) {
  if (!id) {
    return { bankId: '', bankName: '', totalWords: 0, masteredWords: 0, learningWords: 0,
      totalPercent: 0, stages: [], currentPart: 0, partCount: 10, pendingWords: 0 }
  }
  const plan = get(KEYS.STUDY_PLAN + id)
  const progress = bankStorage.readChunked(KEYS.PROGRESS + id) || {}
  const words = get(KEYS.UNKNOWN_WORDS + id) || []
  if (!plan || !words.length) {
    return { bankId: id, bankName: '', totalWords: 0, masteredWords: 0, learningWords: 0,
      totalPercent: 0, stages: [], currentPart: 0, partCount: 10 }
  }
  const sc = {}
  for (let i = 0; i <= 7; i++) sc[i] = 0
  let mastered = 0, learning = 0
  for (const w of words) {
    const wp = progress[w.id]
    const s = wp ? Math.max(0, Math.min(7, wp.stage)) : 0
    sc[s] = (sc[s] || 0) + 1
    if (s >= 7) mastered++
    else if (s > 0) learning++
  }
  const total = words.length || 1
  const stages = STAGE_NAMES.map((name, i) => ({
    stage: i, name, count: sc[i] || 0,
    percent: Math.round(((sc[i] || 0) / total) * 100)
  }))
  return {
    bankId: id, bankName: plan.bankName, totalWords: total,
    masteredWords: mastered, learningWords: learning,
    pendingWords: sc[0], totalPercent: Math.round((mastered / total) * 100),
    stages, currentPart: plan.currentPart, partCount: plan.partCount
  }
}

/* =========================================================================
 * ★ 乱序学习轨道的创建 / 切换 / 清理
 * ========================================================================= */

/**
 * ★ 创建（或同步）「乱序学习轨道」
 * - 份划分与顺序轨完全一致 —— 两轨学的是同一批词、同样的分份，只有份内顺序不同，
 *   因此可以互相对照「我是真记住了，还是只记住了位置」
 * - 进度从 0 开始、完全独立
 * - 不复制词表数据：与顺序轨共用同一份 qb_bank_<base> 缓存
 *   已存在时再调用 = 同步份划分（保留已有 stage），用于顺序轨调整份数/补充单词之后
 * @returns {{success:boolean, bankId?:string, existed?:boolean, count?:number, partCount?:number, error?:string}}
 */
function createShuffleTrack(bankId) {
  const base = baseBankId(bankId || _currentBankId)
  if (!base) return { success: false, error: '缺少词库' }
  const trackId = base + TRACK_SEP

  const srcPlan = get(KEYS.STUDY_PLAN + base)
  if (!srcPlan) return { success: false, error: '该词库还没有学习计划，请先开始学习' }
  const srcWords = get(KEYS.UNKNOWN_WORDS + base) || []
  if (!srcWords.length) return { success: false, error: '该词库还没有单词列表' }

  const oldTrackPlan = get(KEYS.STUDY_PLAN + trackId)
  const existed = !!oldTrackPlan
  const partCount = srcPlan.partCount || 10

  const words = srcWords.map(function (w) {
    return {
      id: w.id, word: w.word, phonetic: w.phonetic, meaning: w.meaning,
      frq: w.frq || 0, part: w.part || 1
    }
  })

  // 进度：首次创建全部 stage=0；已存在则保留（只同步 part 字段）
  const progress = existed ? (bankStorage.readChunked(KEYS.PROGRESS + trackId) || {}) : {}
  const alive = {}
  words.forEach(function (w) {
    alive[w.id] = true
    const wp = progress[w.id]
    if (wp) {
      wp.wordId = w.id
      wp.part = w.part
    } else {
      progress[w.id] = { wordId: w.id, part: w.part, stage: 0, nextReviewAt: 0, forgottenCount: 0 }
    }
  })
  // 清掉顺序轨里已不存在的单词残留进度
  Object.keys(progress).forEach(function (id) { if (!alive[id]) delete progress[id] })

  _setPlan(trackId, {
    bankId: trackId,
    bankName: '乱序·' + (srcPlan.bankName || base),
    totalWords: words.length,
    partCount: partCount,
    currentPart: existed ? (oldTrackPlan.currentPart || 1) : 1,
    createdAt: existed ? (oldTrackPlan.createdAt || Date.now()) : Date.now(),
    updatedAt: Date.now(),
    sourceBankId: base,
    isShuffleBank: true,
    bankVersion: srcPlan.bankVersion
  })
  set(KEYS.UNKNOWN_WORDS + trackId, words)
  try {
    bankStorage.writeChunked(KEYS.PROGRESS + trackId, progress)
  } catch (e) {
    console.error('[dataManager] ❌ 乱序轨进度初始化失败:', e.message || e)
  }

  console.log('[dataManager] 乱序轨', existed ? '已同步' : '已创建', trackId, words.length, '词 /', partCount, '份')
  return { success: true, bankId: trackId, existed: existed, count: words.length, partCount: partCount }
}

/**
 * ★ 切换某词库的学习轨道
 * @param {string} bankId 基础词库 id
 * @param {'seq'|'rnd'} mode
 */
function switchTrack(bankId, mode) {
  const base = baseBankId(bankId || _currentBankId)
  if (!base) return { success: false, error: '缺少词库' }
  if (mode === 'rnd') {
    const r = createShuffleTrack(base)
    if (!r.success) return r
    setTrackMode(base, 'rnd')
    return { success: true, mode: 'rnd', created: !r.existed, bankId: base + TRACK_SEP, count: r.count }
  }
  setTrackMode(base, 'seq')
  return { success: true, mode: 'seq', bankId: base }
}

/** ★ 删除乱序轨（回到顺序轨，顺序轨数据不受影响） */
function removeShuffleTrack(bankId) {
  const base = baseBankId(bankId || _currentBankId)
  if (!base) return { success: false, error: '缺少词库' }
  const trackId = base + TRACK_SEP
  remove(KEYS.STUDY_PLAN + trackId)
  bankStorage.removeChunked(KEYS.PROGRESS + trackId)
  remove(KEYS.UNKNOWN_WORDS + trackId)
  setTrackMode(base, 'seq')
  try {
    const p = 'qb_study_save_' + trackId + '_'
    const keys = wx.getStorageInfoSync().keys || []
    for (const k of keys) if (k.indexOf(p) === 0) wx.removeStorageSync(k)
  } catch (e) {}
  console.log('[dataManager] 乱序轨已删除:', trackId)
  return { success: true }
}

/**
 * ★ 轨道概览（首页轨道切换器用）：两条轨道的进度对照
 * @returns {{baseId, mode, hasShuffle, today, seq, rnd}}
 */
function getTrackOverview(bankId) {
  const base = baseBankId(bankId || _currentBankId)
  if (!base) return null
  const hasShuffle = hasShuffleTrack(base)
  return {
    baseId: base,
    mode: getTrackMode(base),
    hasShuffle: hasShuffle,
    seq: _statsOf(base),
    rnd: hasShuffle ? _statsOf(base + TRACK_SEP) : null,
    day: dailyShuffle.dayKey()
  }
}

// ★ 按考频/特殊顺序设计的词库，不乱序
var NO_SHUFFLE_BANKS = ['taoran', 'liuxiaoyan']   // ★ 精心编排词库名单：仅用于分份弹窗的"建议保序"提示，是否打乱由用户决定

/** Fisher-Yates 洗牌（原地修改） */
function _shuffleArr(arr) {
  for (var i = arr.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr
}

function splitIntoParts(words, n = 10, bankId, freqMode, noShuffle) {
  // 兼容旧 boolean 参数：true→concentrate, false/undefined→even
  if (freqMode === true) freqMode = 'concentrate'
  else if (freqMode === false || freqMode === undefined) freqMode = 'even'

  // ★ 不打乱单词顺序：用户显式选择 noShuffle → 完全按当前顺序轮流均分到各份
  //   （精心排版词库 NO_SHUFFLE_BANKS 也走这里，保持原序）
  if (noShuffle) {
    var nsParts = Array.from({ length: n }, () => [])
    for (var nsi = 0; nsi < words.length; nsi++) {
      nsParts[nsi % n].push(words[nsi])
    }
    return nsParts
  }

  // ★ 按 id 去重（防止输入数据包含重复单词导致同一份出现双倍）
  var seenIds = {}
  var deduped = []
  for (var di = 0; di < words.length; di++) {
    var w = words[di]
    var dedupeKey = w.id || w.word
    if (!seenIds[dedupeKey]) {
      seenIds[dedupeKey] = true
      deduped.push(w)
    }
  }
  if (deduped.length < words.length) {
    console.warn('[splitIntoParts] ⚠️ 输入数据有重复！去重:', words.length, '→', deduped.length)
  }

  var arr = [...deduped]
  console.log('[splitIntoParts] words:', arr.length, 'n:', n, 'bankId:', bankId, 'freqMode:', freqMode)

  // ★ 注意：NO_SHUFFLE_BANKS 不再强制保序——是否打乱完全由用户通过 noShuffle 开关决定
  //   （名单仅用于 part-picker 在用户点开关时提示"建议保持原顺序"）

  // ★ 随机乱序模式：不按考频，纯随机
  if (freqMode === 'random') {
    _shuffleArr(arr)
    var randomParts = Array.from({ length: n }, () => [])
    arr.forEach((w, i) => randomParts[i % n].push(w))
    return randomParts
  }

  // ★ 按考频分组
  var groups = { high: [], mid: [], low: [], none: [] }
  arr.forEach(function(w) {
    var frq = w.frq || 0
    if (frq === 1) groups.high.push(w)
    else if (frq === 2) groups.mid.push(w)
    else if (frq === 3) groups.low.push(w)
    else groups.none.push(w)
  })
  console.log('[splitIntoParts] frq分布: high=' + groups.high.length + ' mid=' + groups.mid.length + ' low=' + groups.low.length + ' none=' + groups.none.length)

  // ★ 每组内部随机乱序（防止A开头排列）
  _shuffleArr(groups.high)
  _shuffleArr(groups.mid)
  _shuffleArr(groups.low)
  _shuffleArr(groups.none)

  if (freqMode === 'concentrate') {
    // ★ 高频集中：各组按词数比例占连续若干份，组内均分
    //   未标注考频(none)的词并入低频组，避免少量未标词独占一整份
    var lowAll = groups.low.concat(groups.none)
    _shuffleArr(lowAll)
    var groupList = [
      { words: groups.high, parts: 0 },
      { words: groups.mid, parts: 0 },
      { words: lowAll, parts: 0 }
    ].filter(function(g) { return g.words.length > 0 })

    // 按词数比例分配份数：每组至少1份，不超过自身词数（避免空份）
    var totalGroup = groupList.reduce(function(s, g) { return s + g.words.length }, 0)
    groupList.forEach(function(g) {
      g.parts = Math.max(1, Math.min(g.words.length, Math.round(g.words.length / totalGroup * n)))
    })

    // 调整各组份数使总和恰为 n
    var diff = n - groupList.reduce(function(s, g) { return s + g.parts }, 0)
    // 份不够：加给「每份词数最多」的组（词多的组多分几份更均匀）
    while (diff > 0) {
      var maxRatio = -1, maxIdx = 0
      for (var ai = 0; ai < groupList.length; ai++) {
        var ra = groupList[ai].words.length / groupList[ai].parts
        if (ra > maxRatio) { maxRatio = ra; maxIdx = ai }
      }
      groupList[maxIdx].parts++
      diff--
    }
    // 份过多：从「每份词数最多」的组减（保护词少的组，避免被减到1份后单词堆积）
    while (diff < 0) {
      var maxR2 = -1, maxI2 = -1
      for (var di2 = 0; di2 < groupList.length; di2++) {
        if (groupList[di2].parts > 1) {
          var rd = groupList[di2].words.length / groupList[di2].parts
          if (rd > maxR2) { maxR2 = rd; maxI2 = di2 }
        }
      }
      if (maxI2 < 0) break
      groupList[maxI2].parts--
      diff++
    }

    // 每组内部轮流均分到该组份数（各份数量差 <= 1，同频词已 shuffle 随机）
    var allParts = []
    groupList.forEach(function(g) {
      var subParts = []
      for (var sp = 0; sp < g.parts; sp++) subParts.push([])
      g.words.forEach(function(w, i) { subParts[i % g.parts].push(w) })
      subParts.forEach(function(p) { allParts.push(p) })
    })

    // ★ 修复（审计 核心问题3）：份数溢出裁剪——当 n < 非空组数时（如填 1 份但有 3 个考频组），
    //   每组至少 1 份导致 allParts.length > n，越界份（part > partCount）单词永久学不到。
    //   将多余的尾部空组/份合并到最后一组。
    while (allParts.length > n) {
      var last = allParts.pop()
      if (allParts.length > 0) {
        allParts[allParts.length - 1] = allParts[allParts.length - 1].concat(last)
      } else {
        allParts.push(last)
        break
      }
    }

    // 兜底：若因词数不足导致 allParts 少于 n，补足空份保持份号对齐
    while (allParts.length < n) allParts.push([])

    console.log('[splitIntoParts] concentrate 分配: ' + groupList.map(function(g) {
      return g.words.length + '词→' + g.parts + '份'
    }).join('，') + '，共' + allParts.length + '份')
    return allParts
  }

  // ★ 均匀分配：每份比例相近，内部高频在前
  // 先分配高频（轮询），再中频，再低频 → 每份内部自然高频在前
  var parts = Array.from({ length: n }, () => [])
  groups.high.forEach((w, i) => parts[i % n].push(w))
  groups.mid.forEach((w, i) => parts[i % n].push(w))
  groups.low.forEach((w, i) => parts[i % n].push(w))
  groups.none.forEach((w, i) => parts[i % n].push(w))
  return parts
}

/**
 * ★ 追加模式：把"重新筛选"新标"不认识"的词合并追加到现有学习计划，绝不覆盖。
 * 用于一本在学词库补充剩余单词：已学词的 .part / stage / 复习安排全部原样保留。
 *
 * @param {string} bankId           词库 ID
 * @param {Array}  newWords         候选集中新标"不认识"的词（精简结构 {id,word,phonetic,meaning,frq}）
 * @param {number} newPartCount     新词分几份（用户自选，默认 10）
 * @param {string} [freqMode]       频率模式，透传给 splitIntoParts
 * @param {boolean}[noShuffle]      是否保持原序，透传给 splitIntoParts
 * @returns {{success:boolean, appended:number, newPartCount:number, error?:string}}
 */
function appendUnknownWords(bankId, newWords, newPartCount, freqMode, noShuffle) {
  if (!bankId) return { success: false, error: 'bankId 为空' }
  if (!newWords || newWords.length === 0) return { success: true, appended: 0, newPartCount: 0 }

  newPartCount = parseInt(newPartCount) || 10
  if (newPartCount < 1) newPartCount = 1

  var plan = getStudyPlan(bankId)
  if (!plan) return { success: false, error: '该词库尚无学习计划，请先正常开始学习' }

  var existing = _getUnknownWordsRaw(bankId) || []
  var existingProgress = getProgress(bankId) || {}
  var currentPart = plan.currentPart || 1
  var oldPartCount = plan.partCount || existing.length || 10

  // 现有词 id 集合（去重 / 排除已在计划中的词，双保险）
  var existingIds = {}
  for (var i = 0; i < existing.length; i++) {
    if (existing[i] && existing[i].id) existingIds[existing[i].id] = true
  }

  var fresh = []
  var seenNew = {}
  for (var j = 0; j < newWords.length; j++) {
    var nw = newWords[j]
    if (!nw || !nw.id) continue
    if (existingIds[nw.id]) continue
    if (seenNew[nw.id]) continue
    seenNew[nw.id] = true
    fresh.push({ id: nw.id, word: nw.word, phonetic: nw.phonetic, meaning: nw.meaning, frq: nw.frq || 0 })
  }
  if (fresh.length === 0) return { success: true, appended: 0, newPartCount: 0 }

  // 把新词分到 newPartCount 份（与新建计划同一套分份逻辑）
  var newParts = splitIntoParts(fresh, newPartCount, bankId, freqMode, noShuffle)

  // 合并：现有词 part<=currentPart 保持不动；part>currentPart 的顺移 newPartCount（给新词腾位置）
  //        新词插入到 currentPart 之后：part = currentPart+1+份序号
  var merged = []
  var progress = existingProgress
  for (var k = 0; k < existing.length; k++) {
    var ew = existing[k]
    if (ew.part > currentPart) {
      ew.part = ew.part + newPartCount
      if (progress[ew.id]) progress[ew.id].part = ew.part
    }
    merged.push(ew)
  }

  for (var p = 0; p < newParts.length; p++) {
    var partNum = currentPart + 1 + p
    for (var q = 0; q < newParts[p].length; q++) {
      var nw2 = newParts[p][q]
      merged.push({
        id: nw2.id, word: nw2.word, phonetic: nw2.phonetic,
        meaning: nw2.meaning, frq: nw2.frq || 0, part: partNum
      })
      // 新词 = 全新单词：stage=0、nextReviewAt=0，走独立复习计划，与老词复习时间无关联
      if (!progress[nw2.id] || progress[nw2.id].stage <= 0) {
        progress[nw2.id] = { wordId: nw2.id, part: partNum, stage: 0, nextReviewAt: 0, forgottenCount: 0 }
      } else {
        // 极罕见：计划外词却已有进度，保留其 stage，仅更新 part
        progress[nw2.id].part = partNum
      }
    }
  }

  // 保存顺序：先词集，再计划（扩 partCount、currentPart 不变），最后进度
  saveUnknownWords(merged, bankId)
  plan.partCount = oldPartCount + newPartCount
  plan.updatedAt = Date.now()
  saveStudyPlan(plan)
  saveProgress(progress, bankId)

  // 补全新词释义（exam 传入的词可能缺 meaning/phonetic），走 bank 缓存无网络请求
  try { enrichUnknownWords(bankId) } catch (e) { /* 不影响主流程 */ }

  return { success: true, appended: fresh.length, newPartCount: newPartCount }
}

/**
 * 从指定份号开始，重新随机分配之后所有份的单词。
 * 例：reshuffleFromPart(bankId, 6) 会把第 6~10 份的单词打乱后重新均分到 6~10 份。
 * @param {string} bankId 词库 ID
 * @param {number} fromPart 从第几份开始（含）
 * @param {number} partCount 总份数，默认 10
 */
function reshuffleFromPart(bankId, fromPart = 2, partCount = 10) {
  const words = _getUnknownWordsRaw(bankId)
  if (!words || words.length === 0) return 0

  const progress = getProgress(bankId)

  const before = []        // fromPart 之前的单词，不动
  const keepSame = []      // fromPart 及之后，但已学过（stage >= 1），保持原份
  const toShuffle = []     // fromPart 及之后，完全未学（stage < 1），打乱重分

  for (const w of words) {
    if (w.part < fromPart) {
      before.push(w)
    } else {
      const wp = progress[w.id]
      // stage >= 1 表示已经有过学习记录（初次背诵完成或进入复习周期），保留原份不动
      if (wp && wp.stage >= 1) {
        keepSame.push(w)
      } else {
        toShuffle.push(w)
      }
    }
  }

  if (toShuffle.length === 0) {
    // 没有可打乱的单词，但可继续更新（以防之前运行中断）
    return 0
  }

  // Fisher-Yates 洗牌（部分词库跳过）
  if (NO_SHUFFLE_BANKS.indexOf(bankId) === -1) {
    for (let i = toShuffle.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [toShuffle[i], toShuffle[j]] = [toShuffle[j], toShuffle[i]]
    }
  }

  // 重新分配到 fromPart ~ partCount
  const remainingParts = Math.max(1, partCount - fromPart + 1)
  const reassigned = toShuffle.map((w, i) => {
    w.part = fromPart + (i % remainingParts)
    return w
  })

  const newWords = [...before, ...keepSame, ...reassigned]
  saveUnknownWords(newWords, bankId)

  // 同步更新 progress 里的 part 字段（只更新被重分的单词）
  for (const w of reassigned) {
    if (progress[w.id]) {
      progress[w.id].part = w.part
    }
  }
  saveProgress(progress, bankId)

  return reassigned.length
}

/**
 * ★ 统计未学单词数（part >= currentPart 且 stage < 2）
 * 用于份数调整时显示"剩余未学单词数"
 */
function countUnlearnedWords(bankId) {
  var plan = getStudyPlan(bankId)
  if (!plan) return 0
  var words = _getUnknownWordsRaw(bankId)
  if (!words || words.length === 0) return 0
  var progress = getProgress(bankId)
  var currentPart = plan.currentPart
  var count = 0
  for (var i = 0; i < words.length; i++) {
    var w = words[i]
    if (w.part >= currentPart) {
      var wp = progress[w.id]
      if (!wp || wp.stage < 2) count++
    }
  }
  return count
}

/**
 * ★ 动态调整份数
 * - 已完成份（part < currentPart）保持不变
 * - 当前份及之后已学（stage >= 2）的单词保留原份
 * - 当前份及之后未学（stage < 2）的单词合并后重新分配到 currentPart ~ newPartCount
 * - 更新 plan.partCount = newPartCount，currentPart 保持不变
 *
 * @param {string} bankId  词库 ID
 * @param {number} newPartCount  新份数（必须 >= currentPart）
 * @returns {{ success: boolean, unlearnedCount?: number, newPartCount?: number, perPart?: number, error?: string }}
 */
function adjustPartCount(bankId, newPartCount, freqMode, noShuffle) {
  // 兼容旧 boolean 参数
  if (freqMode === true) freqMode = 'concentrate'
  else if (freqMode === false || freqMode === undefined) freqMode = 'even'
  try {
    var plan = getStudyPlan(bankId)
    if (!plan) return { success: false, error: '学习计划不存在' }

    var currentPart = plan.currentPart
    if (newPartCount < currentPart) {
      return { success: false, error: '新份数不能少于当前份号（' + currentPart + '）' }
    }

    var words = _getUnknownWordsRaw(bankId)
    if (!words || words.length === 0) return { success: false, error: '没有单词数据' }

    var progress = getProgress(bankId)
    var unlearned = []

    for (var i = 0; i < words.length; i++) {
      var w = words[i]
      if (w.part >= currentPart) {
        var wp = progress[w.id]
        if (!wp || wp.stage < 2) {
          unlearned.push(w)
        }
      }
    }

    if (unlearned.length === 0) {
      return { success: false, error: '没有未学的单词需要调整' }
    }

    // ★ 复用 splitIntoParts 的分组+洗牌逻辑（★ 透传 noShuffle：精心排版词库/用户选择不打乱时保持原序）
    var remainingParts = newPartCount - currentPart + 1
    var parts = splitIntoParts(unlearned, remainingParts, bankId, freqMode || 'even', noShuffle)

    // 给每个词分配 part 号
    for (var p = 0; p < parts.length; p++) {
      var partNum = currentPart + p
      for (var q = 0; q < parts[p].length; q++) {
        var word = parts[p][q]
        word.part = partNum
        if (progress[word.id]) {
          progress[word.id].part = partNum
        } else {
          progress[word.id] = { part: partNum, stage: 0 }
        }
      }
    }

    saveUnknownWords(words, bankId)
    saveProgress(progress, bankId)

    plan.partCount = newPartCount
    saveStudyPlan(plan)

    return {
      success: true,
      unlearnedCount: unlearned.length,
      newPartCount: newPartCount,
      perPart: Math.ceil(unlearned.length / remainingParts)
    }
  } catch (e) {
    return { success: false, error: e.message || String(e) }
  }
}

/**
 * 修复数据：把被错误分散的已学单词归位，未学单词重新打乱。
 * 用于修复旧版 reshuffleFromPart bug 导致的数据散乱。
 * @param {string} bankId 词库 ID
 * @returns {{ fixed: number, reshuffled: number }}
 */
function repairPartition(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { fixed: 0, reshuffled: 0 }

  const { currentPart, partCount } = plan
  const words = _getUnknownWordsRaw(bankId)
  const progress = getProgress(bankId)

  // 每份应有的平均单词数
  const avgPerPart = Math.ceil(words.length / partCount)

  // 1) 把错散到 currentPart 之后（> currentPart）的已学单词搬回 currentPart
  let fixed = 0
  for (const w of words) {
    if (w.part > currentPart) {
      const wp = progress[w.id]
      if (wp && wp.stage >= 1) {
        w.part = currentPart
        if (progress[w.id]) progress[w.id].part = currentPart
        fixed++
      }
    }
  }

  // 2) 统计 currentPart 里已学 / 未学数量
  let learnedInCurrent = 0
  const unlearnedInCurrent = []
  for (const w of words) {
    if (w.part !== currentPart) continue
    const wp = progress[w.id]
    if (wp && wp.stage >= 1) {
      learnedInCurrent++
    } else {
      unlearnedInCurrent.push(w)
    }
  }

  // 3) 如果未学词超出该份应有的上限，裁掉多出来的
  const maxUnlearned = Math.max(0, avgPerPart - learnedInCurrent)
  const excess = maxUnlearned < unlearnedInCurrent.length
    ? unlearnedInCurrent.splice(maxUnlearned)
    : []

  // 4) 收集 currentPart 之后所有未学词 + 从 currentPart 裁出的多余未学词
  const pool = excess.concat(words.filter(w => {
    if (w.part <= currentPart) return false
    const wp = progress[w.id]
    return !wp || wp.stage < 1
  }))

  if (pool.length === 0) {
    saveUnknownWords(words, bankId)
    saveProgress(progress, bankId)
    return { fixed, reshuffled: 0 }
  }

  // 5) Fisher-Yates 洗牌
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  // 6) 均分到 currentPart+1 ~ partCount
  const remainingParts = Math.max(1, partCount - currentPart)
  pool.forEach((w, i) => {
    w.part = currentPart + 1 + (i % remainingParts)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  return { fixed, reshuffled: pool.length }
}

/**
 * 清理多余的复习任务：把当前份中 stage>=2 的单词移出、
 * 重置为未学（stage=0），均分到后面的份数。
 * 用于清理 bug 导致的虚假复习任务。
 * @param {string} bankId
 * @returns {number} 移出的单词数
 */
function dismissExtraReviews(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return 0

  const { currentPart, partCount } = plan
  const words = _getUnknownWordsRaw(bankId)
  const progress = getProgress(bankId)

  const stay = []       // 留在 currentPart 的词（stage < 2 的）
  const removed = []    // 移出的词（stage >= 2）

  for (const w of words) {
    if (w.part === currentPart) {
      const wp = progress[w.id]
      if (wp && wp.stage >= 2) {
        // 重置进度
        wp.stage = 0
        wp.nextReviewAt = 0
        wp.firstStudyAt = 0
        removed.push(w)
      } else {
        stay.push(w)
      }
    }
  }

  if (removed.length === 0) return 0

  // Fisher-Yates 洗牌
  for (let i = removed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [removed[i], removed[j]] = [removed[j], removed[i]]
  }

  // 均分到 currentPart+1 ~ partCount
  const remainingParts = Math.max(1, partCount - currentPart)
  removed.forEach((w, i) => {
    w.part = currentPart + 1 + (i % remainingParts)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)
  return removed.length
}

/**
 * 重建当前份及之后所有份：重置所有进度为未学，重新均分，
 * 然后把当前份中约一半单词标记为"已学过"(stage=1)，
 * 模拟"学了一半"的中间态——不生复习任务、不显示已完成。
 * @param {string} bankId
 * @returns {{ total: number, restored: number }}
 */
function restoreCurrentPart(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { total: 0, restored: 0 }

  const { currentPart, partCount } = plan
  const words = _getUnknownWordsRaw(bankId)
  const progress = getProgress(bankId)

  // 1) 收集 currentPart 及之后所有词，全部重置为 stage 0
  const pool = []
  const now = Date.now()
  for (const w of words) {
    if (w.part >= currentPart) {
      const wp = progress[w.id]
      if (wp) {
        wp.stage = 0
        wp.nextReviewAt = 0
        wp.firstStudyAt = 0
      }
      pool.push(w)
    }
  }

  if (pool.length === 0) return { total: 0, restored: 0 }

  // 2) Fisher-Yates 洗牌
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  // 3) 均分到 currentPart ~ partCount
  const parts = partCount - currentPart + 1
  const perPart = Math.ceil(pool.length / parts)
  const partWords = {}  // part → word[]
  pool.forEach((w, i) => {
    w.part = currentPart + (i % parts)
    if (!partWords[w.part]) partWords[w.part] = []
    partWords[w.part].push(w)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  // 4) 把当前份中前一半标记为 stage=1（学过但未进入复习周期）
  const curWords = partWords[currentPart] || []
  const half = Math.ceil(curWords.length / 2)
  let restored = 0
  for (let i = 0; i < half && i < curWords.length; i++) {
    const w = curWords[i]
    if (progress[w.id]) {
      progress[w.id].stage = 1
      progress[w.id].firstStudyAt = now
      progress[w.id].nextReviewAt = 0
      restored++
    }
  }

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  return { total: pool.length, restored }
}

/**
 * 直接重置当前份及之后：清空进度、重分均分、清除学习保存点。
 * 返回 { count: number, stale: number, staleParts: string } 用于验证。
 * @param {string} bankId
 */
function resetCurrentPart(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { count: 0, stale: 0, staleParts: '' }

  const { currentPart, partCount } = plan
  const words = _getUnknownWordsRaw(bankId)
  let progress = getProgress(bankId)

  // 1) 收集 currentPart 及之后的所有词
  const pool = []
  for (const w of words) {
    if (w.part >= currentPart) {
      pool.push(w)
    }
  }

  // 2) 彻底替换进度：delete 整个条目再新建，保证零残留
  for (const w of pool) {
    delete progress[w.id]
    progress[w.id] = { part: w.part, stage: 0 }
  }

  // 3) Fisher-Yates 洗牌 + 重新均分
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  const parts = partCount - currentPart + 1
  for (let i = 0; i < pool.length; i++) {
    const w = pool[i]
    w.part = currentPart + (i % parts)
    progress[w.id].part = w.part
  }

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  // 4) 清除学习页面保存点 & 复习提醒记录
  try {
    const info = wx.getStorageInfoSync()
    const keys = info.keys || []
    for (const k of keys) {
      if (k.startsWith('qb_study_save_' + bankId) || k === 'qb_reminded_reviews') {
        wx.removeStorageSync(k)
      }
    }
  } catch (e) {}

  // 5) 回读验证
  const vp = getProgress(bankId)
  let stale = 0
  const staleSet = new Set()
  for (const w of words) {
    if (w.part >= currentPart) {
      const wp = vp[w.id]
      if (wp && (wp.stage > 0 || wp.nextReviewAt > 0)) {
        stale++
        if (wp.part) staleSet.add(wp.part)
      }
    }
  }

  return {
    count: pool.length,
    stale,
    staleParts: [...staleSet].sort().join(',')
  }
}

/**
 * 修复因跨天学习 bug 导致的陈旧 firstStudyAt。
 * 仅处理 stage 2~6 且 firstStudyAt >24h 且 nextReviewAt 已过期的词，
 * 将其 firstStudyAt 更新为当前时间并重算下次复习。
 * @param {string} bankId
 * @returns {{ fixed: number, details: string }}
 */
/**
 * ★ 清理 unknown_words 中的重复单词（按 id 去重）
 * 修复已有用户数据中第四份出现双倍单词的问题
 */
function dedupeUnknownWords(bankId) {
  var id = bankId || _currentBankId
  if (!id) return { fixed: 0 }
  var words = _getUnknownWordsRaw(id)
  if (!words || words.length === 0) return { fixed: 0 }

  var seen = {}
  var deduped = []
  var removed = 0
  for (var i = 0; i < words.length; i++) {
    var w = words[i]
    var key = w.id || w.word
    if (!seen[key]) {
      seen[key] = true
      deduped.push(w)
    } else {
      removed++
    }
  }
  if (removed > 0) {
    saveUnknownWords(deduped, id)
    console.log('[dataManager] 去重 unknown_words:', words.length, '→', deduped.length, '(移除', removed, '条重复)')
  }
  return { fixed: removed, before: words.length, after: deduped.length }
}

function fixStaleTimestamps(bankId) {
  const id = bankId || _currentBankId
  if (!id) return { fixed: 0, details: '无活跃词库' }

  const progress = getProgress(id)
  const now = Date.now()
  const oneDayMs = 24 * 3600 * 1000
  let fixed = 0
  const stageNames = { 2: '30分钟', 3: '12小时', 4: '36小时', 5: '84小时', 6: '168小时' }

  for (const wordId of Object.keys(progress)) {
    const wp = progress[wordId]
    if (!wp || wp.stage < 2 || wp.stage >= 7) continue
    if (!wp.firstStudyAt || (now - wp.firstStudyAt <= oneDayMs)) continue
    if (wp.nextReviewAt > 0 && wp.nextReviewAt >= now) continue  // 未过期，跳过

    // 修复：重置 firstStudyAt 为当前时间
    wp.firstStudyAt = now

    // 重算 nextReviewAt
    if (wp.stage === 2) {
      wp.nextReviewAt = now + 30 * 60 * 1000  // 30分钟后
    } else {
      const interval = PASS_INTERVALS[wp.stage]
      if (interval) {
        wp.nextReviewAt = now + interval
      } else {
        wp.nextReviewAt = now + 12 * 3600 * 1000  // 兜底
      }
    }
    fixed++
  }

  if (fixed > 0) {
    saveProgress(progress, id)
  }

  let details = ''
  if (fixed > 0) {
    details = `已修复 ${fixed} 个单词的复习时间线`
  } else {
    details = '未发现需要修复的陈旧时间戳'
  }
  return { fixed, details }
}

/** 导出所有词库的学习进度 */
function exportAllProgress() {
  var allPlans = getAllStudyPlans()
  var data = {
    version: 1,
    exportTime: Date.now(),
    type: 'full_progress',
    plans: []
  }
  for (var i = 0; i < allPlans.length; i++) {
    var p = allPlans[i]
    var planData = {
      bankId: p.bankId,
      bankName: p.plan.bankName,
      plan: p.plan,
      progress: getProgress(p.bankId),
      unknownWords: getUnknownWords(p.bankId)
    }
    data.plans.push(planData)
  }
  return JSON.stringify(data, null, 2)
}

/** 导出当前词库中不认识/没记住的单词（stage<7） */
function exportUnknownWords(bankId) {
  var id = bankId || _currentBankId
  if (!id) return null
  var unknownWords = _getUnknownWordsRaw(id)
  var progress = getProgress(id)
  var result = []
  for (var i = 0; i < unknownWords.length; i++) {
    var w = unknownWords[i]
    var wp = progress[w.id]
    var stage = wp ? (wp.stage || 0) : 0
    if (stage < 7) {
      result.push({
        word: w.word,
        phonetic: w.phonetic || '',
        meaning: w.meaning || '',
        stage: stage,
        part: w.part || 1
      })
    }
  }
  var plan = getStudyPlan(id)
  var data = {
    version: 1,
    exportTime: Date.now(),
    type: 'unknown_words',
    bankName: (plan && plan.bankName) || id,
    words: result
  }
  return JSON.stringify(data, null, 2)
}

/** 导入学习进度（从 exportAllProgress 导出的文件恢复）*/
function importProgress(jsonStr) {
  try {
    var data = JSON.parse(jsonStr)
    if (!data || !data.version || data.type !== 'full_progress') {
      return { success: false, message: '文件格式不正确' }
    }
    var imported = 0
    for (var i = 0; i < data.plans.length; i++) {
      var p = data.plans[i]
      if (p.bankId && p.plan) {
        saveStudyPlan(p.plan)
        if (p.progress) saveProgress(p.progress, p.bankId)
        if (p.unknownWords) saveUnknownWords(p.unknownWords, p.bankId)
        imported++
      }
    }
    return { success: true, count: imported }
  } catch (e) {
    return { success: false, message: '解析失败: ' + e.message }
  }
}

/** 导入自定义词库 */
// ===== 自定义词库 =====
var CUSTOM_BANKS_KEY = 'qb_custom_banks'

/** 将自定义词库加入列表（去重） */
function _addToCustomBanksList(bankId, bankName, count) {
  try {
    var list = wx.getStorageSync(CUSTOM_BANKS_KEY) || []
    list = list.filter(function (b) { return b.id !== bankId })
    list.push({ id: bankId, name: bankName, count: count })
    wx.setStorageSync(CUSTOM_BANKS_KEY, list)
  } catch (e) {}
}

/** 获取自定义词库列表 */
function getCustomBanksList() {
  try {
    return wx.getStorageSync(CUSTOM_BANKS_KEY) || []
  } catch (e) {
    return []
  }
}

/** ★ 重命名自定义词库（更新词库数据 + 列表） */
function renameCustomBank(bankId, newName) {
  newName = (newName || '').trim()
  if (!newName) return { success: false, message: '名称不能为空' }
  // 更新词库数据的 name
  try {
    var bank = bankStorage.readBank(bankId)
    if (bank) {
      bank.name = newName
      bankStorage.writeBank(bankId, bank)
    }
  } catch (e) {}
  // 更新自定义词库列表
  try {
    var list = wx.getStorageSync(CUSTOM_BANKS_KEY) || []
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === bankId) { list[i].name = newName; break }
    }
    wx.setStorageSync(CUSTOM_BANKS_KEY, list)
  } catch (e) {}
  return { success: true }
}

/**
 * ★ 文本格式词库解析（TXT/CSV），自动检测分隔符
 * 支持：每行一词 / word+释义（空格） / word,释义（逗号） / word,音标,释义（CSV三列） / word\t释义（制表符）
 */
function parseTextBank(text) {
  var lines = text.split(/\r?\n/)
  var words = []
  // 检测表头（第一行含 word/单词 等关键词则跳过）
  var firstLine = (lines[0] || '').toLowerCase()
  var hasHeader = firstLine.indexOf('word') >= 0 || firstLine.indexOf('单词') >= 0
  var start = hasHeader ? 1 : 0

  for (var i = start; i < lines.length; i++) {
    var line = (lines[i] || '').trim()
    if (!line) continue
    var word = '', phonetic = '', meaning = ''

    if (line.indexOf('\t') >= 0) {
      // 制表符分隔
      var p = line.split('\t')
      word = (p[0] || '').trim()
      meaning = (p.slice(1).join(' ')).trim()
    } else if (line.indexOf(',') >= 0) {
      // 逗号分隔（CSV），3列时第2列为音标
      var p = line.split(',')
      word = (p[0] || '').trim()
      if (p.length >= 3) { phonetic = (p[1] || '').trim(); meaning = (p.slice(2).join(',')).trim() }
      else { meaning = (p.slice(1).join(',')).trim() }
    } else {
      // 空格分隔：首词为 word，其余为释义；或仅一个词
      var p = line.split(/\s+/)
      word = p[0]
      if (p.length > 1) meaning = p.slice(1).join(' ')
    }
    if (word) words.push({ word: word, phonetic: phonetic, meaning: meaning })
  }
  return words
}

function importCustomBank(content) {
  try {
    var bankId, bankName, words

    // ★ 先尝试 JSON 格式
    var data = null
    try { data = JSON.parse(content) } catch (e) { data = null }

    if (data) {
      // JSON 格式（原有三种结构：{id,name,words} / {type,words} / [数组]）
      if (data.words) {
        bankId = data.id || ('custom_' + Date.now())
        bankName = data.name || data.bankName || '自定义词库'
        words = data.words
      } else if (Array.isArray(data)) {
        bankId = 'custom_' + Date.now()
        bankName = '自定义词库'
        words = data
      } else {
        return { success: false, message: 'JSON 格式不正确，需包含 words 数组' }
      }
    } else {
      // ★ 文本格式（TXT/CSV）自动解析
      words = parseTextBank(content)
      bankName = '导入的词库'
      bankId = 'custom_' + Date.now()
      if (words.length === 0) {
        return { success: false, message: '未识别到有效单词，支持 JSON/TXT/CSV（如 apple n.苹果）' }
      }
    }

    // ★ 防止覆盖系统词库：系统 ID 加 custom_ 前缀
    var systemIds = ['gaokao','cet4','cet6','ky','zhuanba','zhuansi','ielts','toefl','b1','b2','c1','c2','zhongkao','gaozhikao','zhuanshengben','xiaoxue','xuewei','pets3']
    if (systemIds.indexOf(bankId) >= 0) {
      bankId = 'custom_' + bankId
    }

    if (!words || words.length === 0) {
      return { success: false, message: '词库为空' }
    }

    var wordList = []
    for (var i = 0; i < words.length; i++) {
      var w = words[i]
      // ★ 跳过空单词
      if (!w.word || !String(w.word).trim()) continue
      wordList.push({
        id: bankId + '_' + String(10000 + i + 1).slice(1),
        word: String(w.word).trim(),
        phonetic: w.phonetic || '',
        meaning: w.meaning || ''
      })
    }

    if (wordList.length === 0) {
      return { success: false, message: '没有有效的单词（word 字段为空）' }
    }

    var bankData = {
      id: bankId,
      name: bankName,
      count: wordList.length,
      words: wordList
    }
    saveBank(bankId, bankData)

    // ★ 记录到自定义词库列表，使词库广场能显示
    _addToCustomBanksList(bankId, bankName, wordList.length)

    return { success: true, bankId: bankId, bankName: bankName, count: wordList.length }
  } catch (e) {
    return { success: false, message: '解析失败: ' + e.message }
  }
}

// ===== ★ 每日目标打卡系统 =====
var DAILY_GOAL_KEY = 'qb_daily_goal'
var CHECKIN_RECORDS_KEY = 'qb_checkin_records'

// ===== ★ 每日活动流水（精确统计：每次新学/复习都计入发生当天，不被后续复习覆盖）=====
var DAILY_ACTIVITY_KEY = 'qb_daily_activity'
var DAILY_ACTIVITY_KEEP_DAYS = 40   // 趋势图最长看 30 天，多留 10 天余量

/**
 * 记录学习活动（趋势图精确口径）
 * 背景：旧口径用 firstStudyAt/lastReviewedAt 回溯，lastReviewedAt 只存最近一次复习时间，
 *       一个词再次复习后，之前日期的复习记录就被"搬走"，历史复习数被低估。
 *       本流水在事件发生时累加，永久保留当天真实活动量。
 * @param {'new'|'review'} type - new=新学（study 页 _commitStudiedWords），review=复习（review 页 stage 推进）
 * @param {number} [count] - 次数，默认 1
 */
function recordDailyActivity(type, count) {
  try {
    var act = wx.getStorageSync(DAILY_ACTIVITY_KEY) || {}
    var today = _getTodayStr()
    if (!act[today]) act[today] = { new: 0, review: 0 }
    act[today][type] = (act[today][type] || 0) + (count || 1)
    // 修剪：只保留最近 40 天，防止无限增长
    var days = Object.keys(act).sort()
    if (days.length > DAILY_ACTIVITY_KEEP_DAYS) {
      for (var i = 0; i < days.length - DAILY_ACTIVITY_KEEP_DAYS; i++) delete act[days[i]]
    }
    wx.setStorageSync(DAILY_ACTIVITY_KEY, act)
  } catch (e) {}
}

/** 获取每日学习目标（默认 10） */
function getDailyGoal() {
  try { return wx.getStorageSync(DAILY_GOAL_KEY) || 10 } catch (e) { return 10 }
}

/** 设置每日学习目标 */
function setDailyGoal(n) {
  try { wx.setStorageSync(DAILY_GOAL_KEY, n) } catch (e) {}
}

/** 获取今日已学单词数（新学 + 复习，跨所有词库） */
function getTodayLearnCount() {
  var allPlans = getAllStudyPlans(true)   // ★ 含乱序轨：两条轨道的学习量都是真实学习量
  var now = new Date()
  var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  var todayEnd = todayStart + 86400000 - 1
  var count = 0
  for (var i = 0; i < allPlans.length; i++) {
    // ★ 用 _progressRaw 直读轨道 id：列表里已同时含 cet4 与 cet4@r，
    //   再走 getProgress 会把 cet4 解析成乱序轨，导致同一条进度被算两次
    var progress = _progressRaw(allPlans[i].bankId)
    if (!progress) continue
    for (var id in progress) {
      var wp = progress[id]
      if (!wp) continue
      var isNewToday = wp.firstStudyAt && wp.firstStudyAt >= todayStart && wp.firstStudyAt <= todayEnd
      var isReviewedToday = wp.lastReviewedAt && wp.lastReviewedAt >= todayStart && wp.lastReviewedAt <= todayEnd
      if (isNewToday) count++
      else if (isReviewedToday) count++
    }
  }
  return count
}

/**
 * ★ 获取最近 N 天的每日学习统计（新学 + 复习，跨所有词库）
 * 用于首页"学习趋势"柱状图
 * @param {number} days - 天数（7 或 30）
 * @returns {Array<{dateStr, ts, count, newCount, reviewCount}>}
 */
function getDailyStats(days) {
  var allPlans = getAllStudyPlans(true)   // ★ 含乱序轨
  var now = new Date()
  var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  // 初始化最近 N 天的桶
  var buckets = {}
  var dateList = []
  for (var i = days - 1; i >= 0; i--) {
    var d = new Date(todayStart - i * 86400000)
    var dStr = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    buckets[dStr] = { dateStr: dStr, ts: d.getTime(), count: 0, newCount: 0, reviewCount: 0 }
    dateList.push(dStr)
  }

  function tsToDateStr(ts) {
    var d = new Date(ts)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  }

  // 遍历所有词库的 progress
  for (var j = 0; j < allPlans.length; j++) {
    // ★ 同上：直读轨道 id，避免 cet4 被解析成乱序轨造成重复计数
    var progress = _progressRaw(allPlans[j].bankId)
    if (!progress) continue
    for (var id in progress) {
      var wp = progress[id]
      if (!wp) continue

      var newStr = wp.firstStudyAt ? tsToDateStr(wp.firstStudyAt) : null
      var reviewStr = wp.lastReviewedAt ? tsToDateStr(wp.lastReviewedAt) : null

      // 新学
      if (newStr && buckets[newStr]) {
        buckets[newStr].newCount++
        buckets[newStr].count++
      }

      // 复习（避免与新学同一天重复计数）
      if (reviewStr && buckets[reviewStr] && reviewStr !== newStr) {
        buckets[reviewStr].reviewCount++
        buckets[reviewStr].count++
      }
    }
  }

  // 转为数组（按日期升序）
  var result = dateList.map(function (s) { return buckets[s] })

  // ★ 合并每日活动流水（精确口径），与上面的 progress 回溯取较大值：
  //   - 流水上线前的历史日期：只有回溯数据，不受影响
  //   - 流水上线后的日期：流水 ≥ 回溯（回溯的复习侧只记每个词最近一次），自然以流水为准
  try {
    var act = wx.getStorageSync(DAILY_ACTIVITY_KEY) || {}
    for (var r = 0; r < result.length; r++) {
      var a = act[result[r].dateStr]
      if (!a) continue
      var actNew = a.new || 0
      var actReview = a.review || 0
      if (actNew + actReview > result[r].count) {
        result[r].newCount = Math.max(actNew, result[r].newCount)
        result[r].reviewCount = Math.max(actReview, result[r].reviewCount)
        result[r].count = result[r].newCount + result[r].reviewCount
      }
    }
  } catch (e) {}

  return result
}

/** 获取打卡记录 */
function _getCheckinRecords() {
  try { return wx.getStorageSync(CHECKIN_RECORDS_KEY) || {} } catch (e) { return {} }
}

/** 今日日期字符串 */
function _getTodayStr() {
  var d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/**
 * ★ 尝试每日打卡 — 学满目标即打卡，同一天只触发一次
 * @returns {{ checkedIn, count, goal, newlyCheckedIn, streakDays }}
 */
function tryDailyCheckin() {
  var count = getTodayLearnCount()
  var goal = getDailyGoal()
  var todayStr = _getTodayStr()
  var records = _getCheckinRecords()

  // 已打卡
  if (records[todayStr]) {
    return { checkedIn: true, count: count, goal: goal, newlyCheckedIn: false }
  }

  // 未达标
  if (count < goal) {
    return { checkedIn: false, count: count, goal: goal, newlyCheckedIn: false }
  }

  // ★ 达标 + 首次 → 记录打卡
  records[todayStr] = { count: count, time: Date.now() }
  try { wx.setStorageSync(CHECKIN_RECORDS_KEY, records) } catch (e) {}

  var streakInfo = getStreakInfo()
  return { checkedIn: true, count: count, goal: goal, newlyCheckedIn: true, streakDays: streakInfo.streakDays }
}

/**
 * 获取打卡连续天数和今日学习状态
 * @param {string} [bankId] - 可选，缺省时用 getCurrentBankId()
 * @returns {{ streakDays: number, checkedInToday: boolean, todayWords: number }}
 */
function getStreakInfo(bankId) {
  const id = bankId || _currentBankId
  if (!id) return { streakDays: 0, checkedInToday: false, todayWords: 0 }

  const progress = getProgress(id)
  if (!progress) return { streakDays: 0, checkedInToday: false, todayWords: 0 }

  // ★ 学习日期改用全局唯一口径（活动流水 ∪ 打卡记录 ∪ 补签 ∪ firstStudyAt 兜底）
  //   原来这里用 firstStudyAt 反推，会被 _commitStudiedWords 的"超过 12 小时就刷新"打散，
  //   导致"连续打卡 N 天"和记忆环上亮的天数对不上（同一个页面两套口径）。
  const studyDates = getStudyDaySet()
  // ★ 修复（审计 数据安全域 S7）：todayWords 跨所有词库统计——原实现只统计当前词库，
  //   今日在 A 词库学满打卡后切到 B 词库会显示"今日 0 词"，与打卡成功矛盾
  let todayWords = getTodayLearnCount()

  // 计算连续打卡天数
  const dates = Array.from(studyDates).sort().reverse()
  let streakDays = 0
  if (dates.length > 0) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const yesterday = new Date(today.getTime() - 24 * 3600 * 1000)
    const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

    if (dates[0] === todayStr || dates[0] === yesterdayStr) {
      streakDays = 1
      for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1]), curr = new Date(dates[i])
        const diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
        if (Math.abs(diff - 1) < 0.1) streakDays++
        else break
      }
    }
  }

  // ★ 基于实际打卡记录判断（修复：之前只看 todayWords，当天只复习/仅打卡未学新词会误报 false）
  //   打卡记录以本地日期字符串为 key（tryDailyCheckin 用 _getTodayStr() 写入），
  //   同时兼容 UTC 格式（toISOString）以防历史数据用 UTC 日期写入
  const todayStr = _getTodayStr()
  const todayUtcStr = new Date().toISOString().slice(0, 10)
  const checkinRec = _getCheckinRecords()
  const checkedInToday = todayWords > 0 || !!(checkinRec && (checkinRec[todayStr] || checkinRec[todayUtcStr]))

  return { streakDays, checkedInToday, todayWords }
}

/**
 * 获取补签状态信息
 * @returns {{ canMakeup: boolean, makeupCountThisMonth: number, missedDays: string[] }}
 */
function getMakeupInfo() {
  // ★ 与 getStreakInfo/getMonthStudyDates 一致：storage 读取包 try/catch，异常静默降级
  let makeupDays = []
  try {
    makeupDays = wx.getStorageSync(KEYS.MAKEUP_DAYS) || []
  } catch (e) {
    makeupDays = []
  }
  const makeupDaysArr = Array.isArray(makeupDays) ? makeupDays : []

  // 当月补签次数统计
  const now = new Date()
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const makeupCountThisMonth = makeupDaysArr.filter(d => String(d).startsWith(thisMonth)).length

  // 重新构建学习日期集合（含补签），用于判断断签
  const id = getCurrentBankId()
  const progress = id ? getProgress(id) : null
  const studyDates = new Set()
  if (progress) {
    for (const wordId of Object.keys(progress)) {
      const wp = progress[wordId]
      if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
        const d = new Date(wp.firstStudyAt)
        studyDates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
      }
    }
  }
  // ★ 合并显式打卡记录（口径与 getStreakInfo/getMonthStudyDates 一致）
  //   修复：用户"打卡了但没学新词"（纯复习达标）时 firstStudyAt 无记录，
  //   若不加 checkin_records 会被误判为缺卡 → 补签补到已打卡日（绿变橙）
  try {
    const checkinRecords = wx.getStorageSync(CHECKIN_RECORDS_KEY) || {}
    for (const dateStr in checkinRecords) {
      studyDates.add(dateStr)
    }
  } catch (e) {}
  // 注入补签日期
  for (const d of makeupDaysArr) studyDates.add(d)

  const dates = Array.from(studyDates).sort().reverse()

  // 判断连续打卡是否中断
  let streakBroken = true
  if (dates.length > 0) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const yesterday = new Date(today.getTime() - 24 * 3600 * 1000)
    const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

    if (dates[0] === todayStr || dates[0] === yesterdayStr) {
      let sd = 1
      for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1]), curr = new Date(dates[i])
        const diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
        if (Math.abs(diff - 1) < 0.1) sd++
        else break
      }
      if (sd > 0) streakBroken = false
    }
  }

  // 计算可补签日期（★ 修复：不依赖 streakBroken——今天打卡了但中间断一天时，
  //   streakBroken 为 false 导致 missedDays 空、无法补签。改为找"连续链紧邻的第一个缺口"）
  const missedDays = []
  if (dates.length > 0) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const todayStr2 = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    // ★ 修复：yesterdayStr 是上方另一 if 块内的 const（块级作用域），此处直接访问会抛 ReferenceError
    //   （导致 computeStats → getMakeupInfo 中断，成长足迹页永远空白）→ 在本块内重新计算
    const yesterday2 = new Date(today.getTime() - 24 * 3600 * 1000)
    const yesterdayStr2 = `${yesterday2.getFullYear()}-${String(yesterday2.getMonth() + 1).padStart(2, '0')}-${String(yesterday2.getDate()).padStart(2, '0')}`

    // ★ 从最新日期往后找"连续链断开的紧邻缺口"：
    //   如果 dates[0] 是今天/昨天 → 链从它开始，往前数连续天数，缺口=链尾前一天的缺失日
    //   如果 dates[0] 更早（断了好几天）→ 缺口 = dates[0] 的次日（第一个缺失日）
    let gapDate = null
    if (dates[0] === todayStr2 || dates[0] === yesterdayStr2) {
      // 当前链连续到哪天：从 dates[0] 往前找连续
      let chainStartIdx = 0
      for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1]), curr = new Date(dates[i])
        const diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
        if (Math.abs(diff - 1) < 0.1) chainStartIdx = i
        else break
      }
      // 链的最早一天的前一天 = 紧邻缺口（★ 且缺口之后（更早）还必须有学习记录，才是真断签）
      const chainStart = new Date(dates[chainStartIdx])
      chainStart.setDate(chainStart.getDate() - 1)
      if (chainStart < today) {
        const ds = `${chainStart.getFullYear()}-${String(chainStart.getMonth() + 1).padStart(2, '0')}-${String(chainStart.getDate()).padStart(2, '0')}`
        if (!studyDates.has(ds)) {
          // 检查缺口之前（更早）是否还有学习日 → 有才算断签（否则是刚开始打卡，无需补）
          var hasEarlier = false
          for (var ei = chainStartIdx + 1; ei < dates.length; ei++) {
            if (new Date(dates[ei]) < chainStart) { hasEarlier = true; break }
          }
          if (hasEarlier) gapDate = ds
        }
      }
    } else {
      // 最近一次学习很早就断了：缺口 = 最近学习日的次日（第一个缺失日）
      const lastD = new Date(dates[0])
      lastD.setDate(lastD.getDate() + 1)
      if (lastD <= today) {
        const ds = `${lastD.getFullYear()}-${String(lastD.getMonth() + 1).padStart(2, '0')}-${String(lastD.getDate()).padStart(2, '0')}`
        if (!studyDates.has(ds)) gapDate = ds
      }
    }
    if (gapDate) missedDays.push(gapDate)
  }

  // ★ 所有缺卡日（供日历点选补签）：过去、非今天、非未来、无任何记录（学习/打卡/已补签）的日期
  //   用户点哪一天就补哪一天
  const allMissedDays = []
  try {
    const nowD = new Date()
    nowD.setHours(0, 0, 0, 0)
    const firstD = dates.length > 0 ? new Date(dates[dates.length - 1]) : new Date(nowD.getTime() - 90 * 24 * 3600 * 1000)
    // 从最早学习日（或 90 天前）扫到今天【不含今天】（★ 修复（审计 打卡域一般2）：今天未结束不应算缺卡，
    //   否则"补签今天"会消耗月度额度且随后被自动清理回滚）
    let scan = new Date(firstD)
    scan.setHours(0, 0, 0, 0)
    while (scan < nowD) {
      const ds = `${scan.getFullYear()}-${String(scan.getMonth() + 1).padStart(2, '0')}-${String(scan.getDate()).padStart(2, '0')}`
      if (!studyDates.has(ds)) {
        allMissedDays.push(ds)
      }
      scan.setDate(scan.getDate() + 1)
    }
    // 倒序（离今天近的在前）
    allMissedDays.reverse()
  } catch (e) {}

  // ★ 修复：canMakeup 不再依赖 streakBroken（今天打卡但中间断一天时 streakBroken=false，
  //   会误判"无需补签"）——只要有紧邻缺口就允许补签（补签一次恢复一天连续）
  // ★ 修复（审计 打卡域一般1）：同时要求 missedDays.length > 0 ——否则"只昨天学过"时
  //   allMissedDays 有今天的记录（已在上方排除）但无紧邻缺口，完成任务后提示"暂无需补签"任务白做
  const canMakeup = makeupCountThisMonth < 3 && missedDays.length > 0

  // ★ 自动清理误补签：旧版本可能把"已打卡日"误写进 makeup_days（绿变橙 bug），
  //   清理非缺卡日（有真实学习/打卡记录却标了补签的），恢复绿色
  try {
    // 真实记录 = firstStudyAt/checkin（不含补签注入）
    const realDates = new Set()
    if (progress) {
      for (const wordId of Object.keys(progress)) {
        const wp = progress[wordId]
        if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
          const d = new Date(wp.firstStudyAt)
          realDates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
        }
      }
    }
    try {
      const cr = wx.getStorageSync(CHECKIN_RECORDS_KEY) || {}
      for (const dateStr in cr) realDates.add(dateStr)
    } catch (e) {}
    const finalMakeup = makeupDaysArr.filter(function (d) {
      // 保留补签：该日期没有真实学习/打卡记录（是真缺卡日的补签）
      return !realDates.has(d)
    })
    if (finalMakeup.length !== makeupDaysArr.length) {
      wx.setStorageSync(KEYS.MAKEUP_DAYS, finalMakeup)
    }
  } catch (e) {}

  return { canMakeup, makeupCountThisMonth, missedDays, allMissedDays }
}

/**
 * 执行一次补签操作
 * @param {string} dateStr - 补签的日期，格式 'YYYY-MM-DD'
 * @returns {{ success: boolean, message: string }}
 */
function doMakeup(dateStr) {
  try {
    const info = getMakeupInfo()
    // ★ 次数校验始终有效；"无需补签"判断仅用于无指定日期场景
    //   （日历点选明确补某天时，只要次数够 + 那天缺卡即可）
    if (info.makeupCountThisMonth >= 3) {
      return { success: false, message: '本月补签次数已达上限' }
    }
    if (!dateStr && !info.canMakeup) {
      return { success: false, message: '本月补签次数已达上限或无需补签' }
    }

    // ★ 安全校验：只能补"真缺卡日"（未打卡/未学习/未补签），防止误补已打卡日
    if (dateStr) {
      const studyDates = getMonthStudyDates()
      const makeupDays = (() => { try { return wx.getStorageSync(KEYS.MAKEUP_DAYS) || [] } catch (e) { return [] } })()
      if (studyDates.has(dateStr) || (Array.isArray(makeupDays) && makeupDays.indexOf(dateStr) !== -1)) {
        return { success: false, message: '这一天已打卡，无需补签' }
      }
    }

    let makeupDays = wx.getStorageSync(KEYS.MAKEUP_DAYS) || []
    if (!Array.isArray(makeupDays)) makeupDays = []

    // 避免重复补签同一天
    if (makeupDays.indexOf(dateStr) !== -1) {
      return { success: false, message: '该日期已补签' }
    }

    makeupDays.push(dateStr)
    wx.setStorageSync(KEYS.MAKEUP_DAYS, makeupDays)
    return { success: true, message: '补签成功' }
  } catch (e) {
    console.error('[dataManager] doMakeup 失败:', e)
    return { success: false, message: '补签失败: ' + e.message }
  }
}

/**
 * 获取所有学习日期集合（含补签）
 * @param {string} [bankId] - 可选，缺省时用 getCurrentBankId()
 * @returns {Set<string>} 所有学习日期的 "YYYY-MM-DD" 集合
 */
function getMonthStudyDates(bankId) {
  const id = bankId || getCurrentBankId()
  const studyDates = new Set()

  // 1. 遍历学习进度的 firstStudyAt
  const progress = getProgress(id)
  if (progress) {
    for (const wordId of Object.keys(progress)) {
      const wp = progress[wordId]
      if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
        const d = new Date(wp.firstStudyAt)
        studyDates.add(
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        )
      }
    }
  }

  // 2. 注入补签日期
  try {
    const makeupDays = wx.getStorageSync(KEYS.MAKEUP_DAYS) || []
    if (Array.isArray(makeupDays)) {
      for (const day of makeupDays) {
        studyDates.add(day)
      }
    }
  } catch (e) { /* 静默降级 */ }

  // 3. ★ 合并打卡记录（qb_checkin_records 的日期键）
  //   口径统一：纯复习达标产生的打卡日也算已打卡，
  //   否则日历上显示漏卡、断签判定会误判
  try {
    const records = wx.getStorageSync(CHECKIN_RECORDS_KEY) || {}
    for (const day in records) {
      if (records[day]) studyDates.add(day)
    }
  } catch (e) { /* 静默降级 */ }

  return studyDates
}

/**
 * ★★ 唯一口径：哪些日子"算学习/打卡了" ★★
 *   记忆环（环上亮几段）、环心"连续打卡 N 天"、下面那行"本月学了 N 天"
 *   三处**必须**共用这一个函数，否则必然出现数字打架。
 *
 *   满足任一即算这一天有学习：
 *     1. 每日活动流水 qb_daily_activity 当天 new 或 review > 0
 *        —— 事件发生时累加，永久保留当天真实活动量，不会漂移
 *     2. 达标打卡记录 qb_checkin_records
 *     3. 补签 qb_makeup_days
 *     4. 词进度里的 firstStudyAt（兜底：活动流水上线前的老数据 / 换设备恢复）
 *
 *   ⚠️ 绝对不要单独用 firstStudyAt 反推历史日期：
 *      _commitStudiedWords 在 firstStudyAt 超过 12 小时时会把它**刷成当天**，
 *      所以"有 firstStudyAt 的日子"永远只有最近一两天 ——
 *      这正是"环上只亮一个、圆心却显示连续打卡 3 天"的根因。
 * @returns {Set<string>} "YYYY-MM-DD" 集合
 */
function getStudyDaySet() {
  const set = new Set()
  const toDateStr = function (ts) {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  // 1. 每日活动流水（最可靠：事件时累加，复习也不会把记录搬走）
  try {
    const act = wx.getStorageSync(DAILY_ACTIVITY_KEY) || {}
    for (const day in act) {
      const a = act[day]
      if (a && ((a.new || 0) > 0 || (a.review || 0) > 0)) set.add(day)
    }
  } catch (e) { /* 静默降级 */ }

  // 2. 达标打卡记录
  try {
    const records = wx.getStorageSync(CHECKIN_RECORDS_KEY) || {}
    for (const day in records) {
      if (records[day]) set.add(day)
    }
  } catch (e) { /* 静默降级 */ }

  // 3. 补签日期
  try {
    const makeupDays = wx.getStorageSync(KEYS.MAKEUP_DAYS) || []
    if (Array.isArray(makeupDays)) {
      for (const day of makeupDays) set.add(day)
    }
  } catch (e) { /* 静默降级 */ }

  // 4. firstStudyAt 兜底（跨所有词库与轨道；Set 天然去重，不用担心重复统计）
  try {
    const ids = {}
    const cur = getCurrentBankId()
    if (cur) ids[cur] = true
    const plans = getAllStudyPlans(true) || []
    for (const p of plans) { if (p && p.bankId) ids[p.bankId] = true }
    for (const bid of Object.keys(ids)) {
      const progress = getProgress(bid)
      if (!progress) continue
      for (const wordId of Object.keys(progress)) {
        const wp = progress[wordId]
        if (wp && wp.firstStudyAt > 0) set.add(toDateStr(wp.firstStudyAt))
      }
    }
  } catch (e) { /* 静默降级 */ }

  return set
}

// ===== 词库名称兼容迁移（xiaoxue ↔ zhongkao）=====
const NAME_FIX_KEY = 'qb_name_fix_v1'

function migrateBankNames() {
  try {
    if (wx.getStorageSync(NAME_FIX_KEY)) return
  } catch (e) {}
  const allPlans = getAllStudyPlans()
  for (const { bankId, plan } of allPlans) {
    if (bankId === 'xiaoxue' && plan.bankName === '小学核心词') {
      plan.bankName = '中考核心词'
      saveStudyPlan(plan)
    } else if (bankId === 'zhongkao' && plan.bankName === '中考核心词') {
      plan.bankName = '小学核心词'
      saveStudyPlan(plan)
    }
  }
  try { wx.setStorageSync(NAME_FIX_KEY, true) } catch (e) {}
}
try { migrateBankNames() } catch (e) {}

// ===== 本地数据修复 =====

/**
 * 检查本地是否已有词库数据（qb_bank_<bankId>）
 */
function _bankExistsLocally(bankId) {
  const bank = bankStorage.readBank(bankId)
  return !!(bank && bank.words && bank.words.length > 0)
}

/**
 * 修复缺失词库：如果本地有计划但 qb_bank_<bankId> 不存在，自动下载。
 * 解决之前云端恢复时 bank 下载失败导致的"有图标没单词"残留状态。
 */
async function _repairMissingBanks() {
  try {
    const allPlans = getAllStudyPlans()
    for (const { bankId } of allPlans) {
      // 检查 bank 是否存在
      if (!_bankExistsLocally(bankId)) {
        console.log('[dataManager] 🔧 修复缺失词库:', bankId)
        try {
          const wordBanks = require('./wordBanks')
          const bank = await wordBanks.downloadBank(bankId)
          if (bank && bank.words) {
            const plan = getStudyPlan(bankId)
            bankStorage.writeBank(bankId, { id: bankId, name: (plan && plan.bankName) || bankId, words: bank.words })
            console.log('[dataManager] ✅ 词库下载完成:', bankId, bank.words.length, '词')
          }
        } catch (e) {
          console.warn('[dataManager] ⚠️ 词库下载失败:', bankId, e.errMsg || e.message)
        }
      }
      // 检查 unknownWords 是否存在（bank 有但 words 没重建的情况）
      const existingWords = getUnknownWords(bankId)
      if (_bankExistsLocally(bankId) && (!existingWords || existingWords.length === 0)) {
        console.log('[dataManager] 🔧 重建缺失单词列表:', bankId)
        const progress = getProgress(bankId)
        _rebuildUnknownWordsFromLocalBank(bankId, progress)
        const newWords = getUnknownWords(bankId)
        console.log('[dataManager] ✅ 单词列表重建完成:', bankId, (newWords || []).length, '词')
      }
    }
  } catch (e) { console.warn('[dataManager] _repairMissingBanks 异常:', e) }
}

/**
 * 从本地词库（qb_bank_<bankId>）重建 unknownWords，分配 part 字段。
 * 云端不再存 unknownWords（3500 词 × 例句字段 ≈ 500KB 超 512KB 上限），
 * 恢复时从本地 bank.words + progress.part 自动还原。
 */
function _rebuildUnknownWordsFromLocalBank(bankId, progress) {
  if (!bankId) return
  const bank = bankStorage.readBank(bankId)
  if (!bank || !bank.words || bank.words.length === 0) return

  // ★ 检查 progress 中是否有 part 信息
  var hasPartInfo = false
  if (progress) {
    for (var wordId in progress) {
      if (progress[wordId] && progress[wordId].part) { hasPartInfo = true; break }
    }
  }

  if (hasPartInfo) {
    // 有 part 信息 → 从 progress 恢复
    var words = bank.words.map(function (w) {
      var wp = progress ? (progress[w.id] || {}) : {}
      return Object.assign({}, w, { part: wp.part || w.part || 1 })
    })
    words.sort(function (a, b) { return a.part - b.part || a.word.localeCompare(b.word) })
    set(KEYS.UNKNOWN_WORDS + bankId, words)
  } else {
    // ★ 无 part 信息（新用户/数据丢失）→ 用 splitIntoParts 重新分份，避免全部堆在第一份
    var plan = getStudyPlan(bankId)
    var partCount = (plan && plan.partCount) || 10
    var parts = splitIntoParts(bank.words, partCount, bankId, 'even', true)
    var words2 = []
    parts.forEach(function (partWords, partIdx) {
      partWords.forEach(function (w) {
        words2.push(Object.assign({}, w, { part: partIdx + 1 }))
      })
    })
    set(KEYS.UNKNOWN_WORDS + bankId, words2)
    console.log('[dataManager] _rebuildUnknownWordsFromLocalBank: 重新分份', words2.length, '词→', partCount, '份')
  }
}

// ===== 标记词组成词本（重新走 7 遍） =====

/**
 * ★ 把当前词库所有标记词收集为独立词本，重建学习计划（从第 1 遍重新开始 7 遍流程）
 *
 * 设计：
 * - 新词库 ID = 'marked_' + sourceBankId（固定，重复生成 = 覆盖旧词本进度）
 * - 词本数据独立存储（qb_bank_marked_* / qb_progress_marked_* / qb_unknown_words_marked_*），
 *   不污染原词库的进度与生词本
 * - 新计划从 currentPart=1 开始，所有词 stage=0，走完整 7 遍（学习→30min→12h→36h→84h→168h）
 *
 * @param {string} sourceBankId 原词库 ID
 * @param {number} [partCount] 份数（默认 1，全部标记词一份；超出标记词数时自动收敛）
 * @param {object} [options] 分份选项 { freqMode: 'concentrate'|'even'|'random', noShuffle: boolean }
 * @returns {{ success: boolean, bankId?: string, bankName?: string, count?: number, error?: string }}
 */
function createMarkedWordsBank(sourceBankId, partCount, options) {
  if (!sourceBankId) return { success: false, error: '缺少词库' }

  // 1. 收集标记词 wordId
  const progress = getProgress(sourceBankId) || {}
  const markedIds = []
  for (const wordId in progress) {
    if (progress[wordId] && progress[wordId].marked) markedIds.push(wordId)
  }
  if (markedIds.length === 0) {
    return { success: false, error: '当前词库暂无难词本单词' }
  }

  // 2. 从本地词库缓存 + 生词本获取完整单词信息（id/word/phonetic/meaning/frq）
  const wordMap = {}
  try {
    const bank = bankStorage.readBank(sourceBankId)
    if (bank && bank.words) {
      bank.words.forEach(w => { if (w && w.id) wordMap[w.id] = w })
    }
  } catch (e) {}
  const unknownWords = getUnknownWords(sourceBankId) || []
  unknownWords.forEach(w => { if (w && w.id && !wordMap[w.id]) wordMap[w.id] = w })
  // ★ 兜底：极少数标记词不在本地缓存也不在生词本时，用 wordId 本身创建最小记录，
  //   保证功能可用（study 页会再异步从词库补全释义）
  const markedWords = markedIds.map(id => wordMap[id] || { id: id, word: id, phonetic: '', meaning: '', frq: 0 })
  if (markedWords.length === 0) {
    return { success: false, error: '未找到难词的完整信息' }
  }

  // 3. 新词库 ID（标记词本再次生成时覆盖同一个词本）
  const isMarkedSource = sourceBankId.indexOf('marked_') === 0
  const newBankId = isMarkedSource ? sourceBankId : 'marked_' + sourceBankId
  const srcPlan = getStudyPlan(sourceBankId)
  // ★ 在标记词本内再次生成时避免「标记词·标记词·」叠加
  const newBankName = isMarkedSource
    ? ((srcPlan && srcPlan.bankName) || sourceBankId)
    : ('难词本·' + ((srcPlan && srcPlan.bankName) || sourceBankId))

  // 4. 份数收敛：至少 1 份，且不超过标记词数（避免空份）
  const total = markedWords.length
  const parts = Math.max(1, Math.min(parseInt(partCount) || 1, total))

  // 5. 分份 + 组装带 part 的词表
  // ★ 标记词本默认均匀分配 + 不打乱标记顺序；用户可在选择器里切换
  const opt = options || {}
  const freqMode = opt.freqMode === 'even' ? 'even' : (opt.freqMode === 'random' ? 'random' : 'concentrate')
  const noShuffle = opt.noShuffle === true
  const split = splitIntoParts(markedWords, parts, newBankId, freqMode, noShuffle)
  const wordsWithPart = []
  split.forEach((partWords, partIdx) => {
    partWords.forEach(w => {
      wordsWithPart.push({
        id: w.id, word: w.word, phonetic: w.phonetic || '',
        meaning: w.meaning || '', frq: w.frq || 0, part: partIdx + 1
      })
    })
  })

  // 6. 保存词库数据（study 页异步补 frq 等字段用；本地词库缓存）
  saveBank(newBankId, {
    id: newBankId, name: newBankName, count: total, words: markedWords
  })

  // 7. 保存学习计划（重新从第 1 份开始）
  saveStudyPlan({
    bankId: newBankId, bankName: newBankName, totalWords: total,
    partCount: parts, currentPart: 1, createdAt: Date.now(),
    sourceBankId: sourceBankId, isMarkedBank: true, bankVersion: 1
  })

  // 8. 初始化进度（全部 stage=0，重新走 7 遍）
  const newProgress = {}
  wordsWithPart.forEach(w => {
    newProgress[w.id] = {
      wordId: w.id, part: w.part, stage: 0,
      nextReviewAt: 0, forgottenCount: 0, marked: false,
      modifiedAt: Date.now()
    }
  })
  saveProgress(newProgress, newBankId)
  saveUnknownWords(wordsWithPart, newBankId)

  // 9. 当前词库已由 saveStudyPlan 内部切换到标记词词本
  return { success: true, bankId: newBankId, bankName: newBankName, count: total }
}

/** ★ 清除全部数据（重置打卡 / 重新开始）
 *  删除所有本地学习、打卡、补签、目标、偏好、缓存等数据，
 *  但【保留会员缓存 vip_status】（云端 membership 为权威源，避免误清导致付费权益显示异常）。
 *  云端已上传的备份文件保留，仅清本地。
 * @returns {{ removed: number }}
 */
function clearAllData() {
  var removed = 0
  var skip = {
    vip_status: true,   // 会员缓存：云端权威，不清避免付费权益显示异常
    themeMode: true     // ★ 修复（审计 数据管理域 N-5）：保留夜间模式偏好（原实现会误清，文案未说明）
  }
  var keys = []
  try { keys = wx.getStorageInfoSync().keys || [] } catch (e) {}
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i]
    if (skip[k]) continue
    var isOur = k.indexOf('qb_') === 0 ||
      k === 'favorite_articles' || k === 'lastStudyTime' || k === 'poster_last_style' ||
      k === 'guideShown' || k === 'tutorialShown' || k === 'audio_guide_shown' ||
      k === 'smart_repeat_enabled' || k === 'last_subscribe_time' || k === 'last_subscribe_reject_time' ||
      k === 'lastGrammarSettings' ||
      // ★ 修复（审计 复习域 S11）：带词库后缀的标记词复习进度用前缀匹配（原精确匹配永不命中 → 清空后残留）
      k.indexOf('marked_words_review_progress') === 0
    if (!isOur) continue
    try { wx.removeStorageSync(k); removed++ } catch (e) {}
  }
  // 重置内存态
  _currentBankId = ''
  console.log('[dataManager] clearAllData: 清除', removed, '个 key')
  return { removed: removed }
}

module.exports = {
  setCurrentBankId, getCurrentBankId,
  // ★ 学习轨道（顺序轨 / 乱序轨）
  TRACK_SEP, isShuffleTrack, baseBankId, getTrackMode, setTrackMode,
  getCurrentTrackId, isCurrentTrackShuffle, hasShuffleTrack,
  createShuffleTrack, switchTrack, removeShuffleTrack, getTrackOverview,
  getStudyPlan, saveStudyPlan, removeStudyPlan, getAllStudyPlans,
  getProgress, getProgressLite, saveProgress, getWordProgress, updateWordProgress, getMarkedWords,
  getUnknownWords, saveUnknownWords, enrichUnknownWords,
  getHardWords, getHardWordCount, isHardWord, addHardWord, removeHardWord,
  getTodayReviewedWords,
  getStreakInfo, getMakeupInfo, doMakeup, getMonthStudyDates, getStudyDaySet,
  getDailyGoal, setDailyGoal, getTodayLearnCount, getDailyStats, tryDailyCheckin, recordDailyActivity,
  getBank, saveBank,
  // ★ 精心排版词库列表（学习/导出时保持原序不 shuffle）
  getNoShuffleBanks: function () { return NO_SHUFFLE_BANKS.slice() },
  STAGE_NAMES, REVIEW_TYPE_MAP, REVIEW_LABELS, PASS_INTERVALS,
  MAX_STAGE,
  getPassOffset, getReviewType, getRoundLabel, isExtraRound,
  calcNextReview, calcNextReviewRolling, getStats, splitIntoParts, appendUnknownWords,
  reshuffleFromPart, resetCurrentPart,
  countUnlearnedWords, adjustPartCount,
  fixStaleTimestamps,
  dedupeUnknownWords,
  exportAllProgress, exportUnknownWords,
  clearAllData,
  createMarkedWordsBank,
  importProgress, importCustomBank, renameCustomBank,
  debugStorageState,
  emergencyCleanup: _emergencyCleanup
}
