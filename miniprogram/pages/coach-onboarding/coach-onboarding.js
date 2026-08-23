var coachProfile = require('../../services/coachProfile')

var STAGES = [
  { key: 'primary', label: '小学阶段' },
  { key: 'junior', label: '初中阶段' },
  { key: 'senior', label: '高中阶段' },
  { key: 'college', label: '大学阶段' },
  { key: 'kaoyan', label: '考研冲刺' },
  { key: 'worknew', label: '职场应用' },
  { key: 'abroad', label: '留学备考' },
  { key: 'adult', label: '兴趣自学' },
  { key: 'other', label: '其他' }
]
var PURPOSES = [
  { key: 'exam', label: '考试提分' },
  { key: 'daily', label: '日常交流' },
  { key: 'reading', label: '读原版书' },
  { key: 'movie', label: '看剧无字幕' },
  { key: 'writing', label: '写作表达' },
  { key: 'other', label: '其他' }
]
var PAINPOINTS = [
  { key: 'tense', label: '时态' },
  { key: 'relative', label: '定语从句' },
  { key: 'passive', label: '被动语态' },
  { key: 'nonfinite', label: '非谓语动词' },
  { key: 'subjunctive', label: '虚拟语气' },
  { key: 'agreement', label: '主谓一致' },
  { key: 'clause', label: '从句' },
  { key: 'prep', label: '介词' },
  { key: 'other', label: '其他' }
]

Page({
  data: {
    stages: STAGES,
    purposes: PURPOSES,
    painPoints: PAINPOINTS,
    stage: '',
    purpose: [],
    purposeMap: {},
    painPointsSel: [],
    painMap: {},
    goal: '',
    canSubmit: false
  },

  onStageTap(e) {
    var key = e.currentTarget.dataset.key
    this.setData({ stage: key, canSubmit: !!(key && this.data.purpose.length) })
  },

  onTogglePurpose(e) {
    var key = e.currentTarget.dataset.key
    var arr = this.data.purpose.slice()
    var map = Object.assign({}, this.data.purposeMap)
    if (map[key]) { delete map[key]; var i = arr.indexOf(key); if (i >= 0) arr.splice(i, 1) }
    else { map[key] = true; arr.push(key) }
    this.setData({ purpose: arr, purposeMap: map, canSubmit: !!(this.data.stage && arr.length) })
  },

  onTogglePain(e) {
    var key = e.currentTarget.dataset.key
    var arr = this.data.painPointsSel.slice()
    var map = Object.assign({}, this.data.painMap)
    if (map[key]) { delete map[key]; var i = arr.indexOf(key); if (i >= 0) arr.splice(i, 1) }
    else { map[key] = true; arr.push(key) }
    this.setData({ painPointsSel: arr, painMap: map })
  },

  onGoalInput(e) {
    this.setData({ goal: e.detail.value })
  },

  _check() {
    return !!(this.data.stage && this.data.purpose.length)
  },

  onSave() {
    if (!this._check()) {
      wx.showToast({ title: '请选择阶段和目的', icon: 'none' })
      return
    }
    var profile = {
      stage: this.data.stage,
      purpose: this.data.purpose,
      painPoints: this.data.painPointsSel,
      goal: this.data.goal || '',
      onboardedAt: Date.now()
    }
    coachProfile.saveUserProfile(profile)

    // ★ 同步沉淀为结构化长期档案（身份/偏好/目标/薄弱点）
    var stageLabel = '', stageKeys = {}
    STAGES.forEach(function (s) { stageKeys[s.key] = s.label })
    var purposeLabel = [], purposeKeys = {}
    PURPOSES.forEach(function (p) { purposeKeys[p.key] = p.label })
    var painLabel = [], painKeys = {}
    PAINPOINTS.forEach(function (p) { painKeys[p.key] = p.label })
    var facts = []
    if (this.data.stage) {
      stageLabel = stageKeys[this.data.stage] || this.data.stage
      facts.push({ kind: 'identity', theme: '学习阶段', text: '当前处于' + stageLabel })
    }
    if (this.data.purpose.length) {
      purposeLabel = this.data.purpose.map(function (k) { return purposeKeys[k] || k })
      facts.push({ kind: 'preference', theme: '学习目的', text: '学英语主要是为了' + purposeLabel.join('、') })
    }
    if (this.data.goal) {
      facts.push({ kind: 'goal', theme: '学习目标', text: String(this.data.goal).slice(0, 60) })
    }
    if (this.data.painPointsSel.length) {
      painLabel = this.data.painPointsSel.map(function (k) { return painKeys[k] || k })
      facts.push({ kind: 'weakness', theme: '自述薄弱点', text: '自述薄弱语法：' + painLabel.join('、') })
    }
    if (facts.length) coachProfile.addFacts(facts)

    wx.showToast({ title: '已保存', icon: 'success' })
    setTimeout(function () {
      wx.redirectTo({ url: '/pages/coach/coach' })
    }, 800)
  }
})
