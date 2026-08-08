/**
 * 搭子打卡 · 组队互相监督（2~5 人）
 * ─────────────────────────────
 * - 无队伍：创建队伍 / 输入邀请码加入
 * - 有队伍：队伍名 + 成员列表（今日打卡 ✅/⏳）+ 全队连续天数 + 满勤进度 + 邀请分享 + 退出
 * - 分享卡片：/pages/team/team?joinTeamId=xxx → 自动加入 + 请求搭子订阅授权
 * - 每日打卡由学习完成自动触发（study 页 fire-and-forget 调 teamService.checkin）
 */
const subscribeMessage = require('../../utils/subscribeMessage')

/** 今天日期 YYYY-MM-DD（与云端 checkins 日期键格式一致） */
function _todayStr() {
  const d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

Page({
  data: {
    themeClass: '',
    loading: true,
    hasTeam: false,
    errMsg: '',
    // 队伍信息
    teamName: '',
    isLeader: false,
    members: [],
    currentStreak: 0,
    progressText: '',
    teamFull: false,
    todayCheckedIn: false,
    // 创建/加入输入
    showCreate: false,
    createName: '',
    showJoin: false,
    joinCode: ''
  },

  onLoad(options) {
    this._syncTheme()
    this._myOpenid = ''       // 自己的 openid（异步获取，用于队长/自己标记）
    this._shareTeamId = ''    // 分享卡片用 teamId
    this._autoJoinDone = false
    this._joining = false
    try { wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] }) } catch (e) {}

    // 异步获取自己的 openid（拿不到不影响主流程）
    var self = this
    wx.cloud.callFunction({ name: 'getOpenid' })
      .then(function (res) { self._myOpenid = (res.result && res.result.openid) || '' })
      .catch(function () {})

    if (options && options.joinTeamId) {
      // ★ 分享卡片进入：自动加入队伍
      this._joinByCode(options.joinTeamId, true)
    } else {
      this._loadMyTeam()
    }
  },

  onShow() {
    // 加入流程中不刷新；已有队伍时刷新成员打卡状态（如从学习页返回）
    if (this._joining) return
    if (this.data.hasTeam) this._loadMyTeam(true)
  },

  _syncTheme() {
    try {
      var dark = wx.getStorageSync('themeMode') === 'dark'
      var tc = dark ? 'theme-dark' : ''
      if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
    } catch (e) {}
  },

  // ===== 加载我的队伍 =====
  _loadMyTeam(silent) {
    var self = this
    if (!silent) this.setData({ loading: true })
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'getMyTeam' } })
      .then(function (res) {
        var r = res.result || {}
        if (r.ok && r.team) self._applyTeam(r.team)
        else self.setData({ loading: false, hasTeam: false, errMsg: '' })
      })
      .catch(function (err) {
        console.warn('[team] getMyTeam 失败:', err)
        self.setData({ loading: false, hasTeam: false, errMsg: '队伍服务暂不可用，请稍后重试' })
      })
  },

  // ===== 应用队伍数据 =====
  _applyTeam(team) {
    var today = _todayStr()
    var checkins = (team && team.checkins) || {}
    var todayList = checkins[today] || []
    var leaderOpenid = (team && (team.leaderOpenid || team.leader)) || ''
    var myOpenid = this._myOpenid
    var members = (team && team.members) || []

    var list = members.map(function (m) {
      var checked = todayList.indexOf(m.openid) >= 0
      // 兼容云函数直接在成员上返回打卡标记
      if (m.checkedInToday !== undefined) checked = !!m.checkedInToday
      return {
        openid: m.openid,
        nickName: m.nickName || '搭子',
        avatarUrl: m.avatarUrl || '',
        checkedInToday: checked,
        isLeader: !!(leaderOpenid && m.openid === leaderOpenid),
        isSelf: !!(myOpenid && m.openid === myOpenid)
      }
    })

    var myChecked = !!(myOpenid && todayList.indexOf(myOpenid) >= 0)
    var streak = (team && team.currentStreak) || 0

    // ★ 分享用的 teamId：优先取队伍 _id，再调 invite 兜底
    this._shareTeamId = (team && (team._id || team.teamId)) || ''
    this._prefetchInvite()

    this.setData({
      loading: false,
      hasTeam: true,
      errMsg: '',
      teamName: (team && team.teamName) || '我的队伍',
      isLeader: !!(team && team.isLeader) || !!(myOpenid && leaderOpenid === myOpenid),
      members: list,
      currentStreak: streak,
      progressText: streak + '/7 天',
      teamFull: members.length >= 5,
      todayCheckedIn: myChecked,
      showCreate: false,
      showJoin: false
    })
  },

  /** 预取邀请用的 teamId（静默，失败不影响页面） */
  _prefetchInvite() {
    var self = this
    if (this._shareTeamId) return
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'invite' } })
      .then(function (res) {
        var r = res.result || {}
        if (r.ok && (r.teamId || (r.team && r.team._id))) {
          self._shareTeamId = r.teamId || (r.team && r.team._id)
        }
      })
      .catch(function () {})
  },

  // ===== 创建 / 加入输入 =====
  onShowCreate() { this.setData({ showCreate: true, showJoin: false }) },
  onShowJoin() { this.setData({ showJoin: true, showCreate: false }) },
  onCreateInput(e) { this.setData({ createName: e.detail.value }) },
  onJoinInput(e) { this.setData({ joinCode: e.detail.value }) },

  // ===== 创建队伍 =====
  onCreateTeam() {
    var name = (this.data.createName || '').trim()
    var self = this
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'create', teamName: name } })
      .then(function (res) {
        var r = res.result || {}
        if (r.ok && r.team) {
          self._applyTeam(r.team)
          // ★ 组队成功请求搭子提醒授权（每天可弹一次补额度）
          self._requestTeamSubscribe()
          wx.showToast({ title: '队伍创建成功 🎉', icon: 'none' })
        } else {
          wx.showToast({ title: r.error || '创建失败', icon: 'none' })
        }
      })
      .catch(function (err) {
        console.warn('[team] create 失败:', err)
        wx.showToast({ title: '创建失败，请稍后重试', icon: 'none' })
      })
  },

  // ===== 加入队伍（输入邀请码）=====
  onJoinTeam() {
    var code = (this.data.joinCode || '').trim()
    if (!code) { wx.showToast({ title: '请输入邀请码', icon: 'none' }); return }
    this._joinByCode(code, false)
  },

  /** 加入队伍（code = teamId；分享进入时 auto=true，失败回退到无队伍入口） */
  _joinByCode(code, auto) {
    var self = this
    this._joining = true
    wx.showLoading({ title: '加入中...', mask: true })
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'join', teamId: code } })
      .then(function (res) {
        wx.hideLoading()
        self._joining = false
        self._autoJoinDone = true
        var r = res.result || {}
        if (r.ok && r.team) {
          self._applyTeam(r.team)
          // ★ 加入成功请求搭子订阅授权（每天可弹一次补额度）
          self._requestTeamSubscribe()
          if (!auto) wx.showToast({ title: '加入成功 🎉', icon: 'none' })
        } else {
          wx.showModal({ title: '加入失败', content: r.error || '队伍不存在或已满', showCancel: false })
          self.setData({ loading: false, hasTeam: false })
        }
      })
      .catch(function (err) {
        wx.hideLoading()
        self._joining = false
        self._autoJoinDone = true
        console.warn('[team] join 失败:', err)
        wx.showModal({ title: '加入失败', content: '网络异常，请稍后重试', showCancel: false })
        self.setData({ loading: false, hasTeam: false })
      })
  },

  // ===== 邀请队友 =====
  onInviteTap() {
    var self = this
    if (this.data.teamFull) { wx.showToast({ title: '队伍已满（最多 5 人）', icon: 'none' }); return }
    // 调 invite 确保拿到分享用的 teamId（open-type=share 会自动拉起分享面板，onShareAppMessage 读取 _shareTeamId）
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'invite' } })
      .then(function (res) {
        var r = res.result || {}
        if (r.ok && (r.teamId || (r.team && r.team._id))) {
          self._shareTeamId = r.teamId || (r.team && r.team._id)
          wx.showToast({ title: '选择好友，发送邀请卡片', icon: 'none' })
        } else {
          wx.showToast({ title: r.error || '邀请失败', icon: 'none' })
        }
      })
      .catch(function () { wx.showToast({ title: '邀请失败，请稍后重试', icon: 'none' }) })
  },

  // ===== 退出队伍 =====
  onQuitTeam() {
    var self = this
    wx.showModal({
      title: '退出队伍',
      content: '退出后需重新邀请才能加入，确定退出吗？',
      confirmText: '退出',
      confirmColor: '#EF4444',
      success: function (res) {
        if (!res.confirm) return
        wx.cloud.callFunction({ name: 'teamService', data: { action: 'quit' } })
          .then(function (res2) {
            var r = res2.result || {}
            if (r.ok) {
              self._shareTeamId = ''
              self.setData({ loading: false, hasTeam: false, errMsg: '', showCreate: false, showJoin: false })
              wx.showToast({ title: '已退出队伍', icon: 'none' })
            } else {
              wx.showToast({ title: r.error || '退出失败', icon: 'none' })
            }
          })
          .catch(function () { wx.showToast({ title: '退出失败，请稍后重试', icon: 'none' }) })
      }
    })
  },

  // ===== 请求搭子订阅授权（每天可弹一次补额度，失败静默）=====
  _requestTeamSubscribe() {
    try {
      subscribeMessage.requestTeamSubscribe().catch(function () {})
    } catch (e) {}
  },

  // ===== 分享邀请卡片 =====
  onShareAppMessage() {
    if (this._shareTeamId) {
      return {
        title: '和我一起打卡背单词！',
        path: '/pages/team/team?joinTeamId=' + this._shareTeamId
      }
    }
    return { title: '七遍词 · 搭子打卡', path: '/pages/team/team' }
  }
})
