const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

var MAX_MEMBERS = 5

/**
 * 搭子打卡系统 - 队伍服务
 * 动作分发：create / join / checkin / getMyTeam / quit / invite
 */
exports.main = async (event, context) => {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  var action = event && event.action

  if (!openid) return { ok: false, error: 'no_openid' }

  try {
    switch (action) {
      case 'create':
        return await _create(openid, event)
      case 'join':
        return await _join(openid, event)
      case 'checkin':
        return await _checkin(openid, event)
      case 'getMyTeam':
        return await _getMyTeam(openid)
      case 'quit':
        return await _quit(openid)
      case 'invite':
        return await _invite(openid)
      case 'diag':
        // ★ 诊断：返回云函数实际运行环境 + 集合访问测试（定位 502005）
        try {
          var envInfo = cloud.getWXContext()
          var collTest = {}
          try {
            var r1 = await db.collection('user_teams').limit(1).get()
            collTest.user_teams = 'ok'
          } catch (e1) {
            collTest.user_teams = e1.errCode + ' ' + (e1.errMsg || e1.message)
          }
          try {
            var r2 = await db.collection('teams').limit(1).get()
            collTest.teams = 'ok'
          } catch (e2) {
            collTest.teams = e2.errCode + ' ' + (e2.errMsg || e2.message)
          }
          return {
            ok: true,
            diag: {
              openid: openid,
              env: envInfo.ENV || 'unknown',
              source: envInfo.SOURCE || 'unknown',
              collections: collTest
            }
          }
        } catch (diagErr) {
          return { ok: false, error: 'diag_fail: ' + diagErr.message }
        }
      default:
        return { ok: false, error: 'unknown_action' }
    }
  } catch (e) {
    console.error('[teamService]', action, 'error:', e.message)
    return { ok: false, error: e.message }
  }
}

/** 创建队伍 */
async function _create(openid, event) {
  // 检查用户是否已有队伍
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (mine.data && mine.data.length > 0) return { ok: false, error: '已有队伍' }

  var teamName = (event.teamName || '').toString().trim() || '我的搭子队伍'
  var now = Date.now()

  var addRes = await db.collection('teams').add({
    data: {
      leaderOpenid: openid,
      teamName: teamName,
      members: [{
        openid: openid,
        nickName: event.nickName || '',
        avatarUrl: event.avatarUrl || '',
        joinedAt: now
      }],
      checkins: {},
      currentStreak: 0,
      lastCheckinDate: '',
      createdAt: now
    }
  })
  var teamId = addRes._id

  // 写 user_teams 索引
  await db.collection('user_teams').add({
    data: { openid: openid, teamId: teamId, joinedAt: now }
  })

  console.log('[teamService] create ok | teamId:', teamId, '| leader:', openid)

  // ★ 返回完整 team 对象（与 _getMyTeam 结构一致），前端 _applyTeam 直接渲染
  var team = {
    teamId: teamId,
    teamName: teamName,
    leaderOpenid: openid,
    members: [{
      openid: openid,
      nickName: event.nickName || '',
      avatarUrl: event.avatarUrl || '',
      joinedAt: now
    }],
    checkins: {},
    currentStreak: 0,
    lastCheckinDate: '',
    todayChecked: [],
    myOpenid: openid
  }
  return { ok: true, team: team }
}

/** 加入队伍 */
async function _join(openid, event) {
  var teamId = event.teamId
  if (!teamId) return { ok: false, error: '队伍不存在' }

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var members = team.members || []
  if (members.length >= MAX_MEMBERS) return { ok: false, error: '队伍已满' }

  // 已在队伍里（防重复加入）
  var inTeam = members.some(function (m) { return m.openid === openid })
  if (inTeam) return { ok: false, error: '已有队伍' }

  // 用户是否已有其他队伍
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (mine.data && mine.data.length > 0) return { ok: false, error: '已有队伍' }

  var now = Date.now()
  await db.collection('teams').doc(teamId).update({
    data: {
      members: _.push([{
        openid: openid,
        nickName: event.nickName || '',
        avatarUrl: event.avatarUrl || '',
        joinedAt: now
      }])
    }
  })

  // 写 user_teams 索引
  await db.collection('user_teams').add({
    data: { openid: openid, teamId: teamId, joinedAt: now }
  })

  console.log('[teamService] join ok | teamId:', teamId, '| openid:', openid)

  // ★ 返回完整 team 对象（与 _getMyTeam 结构一致），前端 _applyTeam 直接渲染
  var nowDate = _formatDate(Date.now())
  var joinedTeam = {
    teamId: teamId,
    teamName: team.teamName || '',
    leaderOpenid: team.leaderOpenid || '',
    members: members.concat([{
      openid: openid,
      nickName: event.nickName || '',
      avatarUrl: event.avatarUrl || '',
      joinedAt: Date.now()
    }]),
    checkins: team.checkins || {},
    currentStreak: team.currentStreak || 0,
    lastCheckinDate: team.lastCheckinDate || '',
    todayChecked: (team.checkins || {})[nowDate] || [],
    myOpenid: openid
  }
  return { ok: true, team: joinedTeam }
}

/** 今日打卡 */
async function _checkin(openid, event) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var today = _formatDate(Date.now())
  var checkins = team.checkins || {}
  var todayList = checkins[today] || []
  var streak = (team.currentStreak || 0)  // ★ 默认返回当前全队连续天数（未满员时不变）

  // 今日已打卡
  if (todayList.indexOf(openid) >= 0) return { ok: false, error: '今日已打卡' }

  // 写入打卡记录
  todayList.push(openid)
  var newCheckins = Object.assign({}, checkins)
  newCheckins[today] = todayList

  var updateData = { checkins: newCheckins }
  var totalMembers = (team.members || []).length

  // ★ 全队连续打卡：只有「全员都打卡」的那天才推进 streak
  //   - 单个成员打卡：只记录 checkins，不动 streak（不算全队打卡日）
  //   - 最后一名成员打卡（todayList 满员）：昨天也全员打卡 → streak+1；否则从 1 重新开始
  if (totalMembers > 0 && todayList.length >= totalMembers) {
    var yDate = _formatDate(Date.now() - 24 * 3600 * 1000)
    var yList = newCheckins[yDate] || []
    var yFull = yList.length >= totalMembers
    streak = yFull ? (team.currentStreak || 0) + 1 : 1
    updateData.lastCheckinDate = today
    updateData.currentStreak = streak

    // ★ 搭子连续打卡奖励：每满 7 天 → 全队每人发 2 天会员 coupon
    //   ≥档位即触发：连续 8 天 → 发 7 档；15 天 → 发 14 档（向下取整到最近 7 的倍数）
    if (streak >= 7) {
      var tier = Math.floor(streak / 7) * 7
      if (tier >= 7) {
        var rewardedTiers = team.rewardTiers || {}
        if (!rewardedTiers[tier]) {
          rewardedTiers[tier] = true
          updateData.rewardTiers = rewardedTiers
          // 给全队每个成员写 membership coupon（fire-and-forget，失败不影响打卡）
          var members = team.members || []
          var couponData = {
            type: 'vip_days',
            days: 2,
            tier: tier,
            source: 'team',
            expireAt: Date.now() + 30 * 24 * 3600 * 1000,  // 30 天内领取有效
            title: '搭子连续打卡 ' + tier + ' 天 · 送 2 天会员',
            desc: '你们队伍坚持全队打卡 ' + tier + ' 天！每人奖励 2 天全功能会员'
          }
          for (var mi = 0; mi < members.length; mi++) {
            if (!members[mi] || !members[mi].openid) continue
            _grantMemberCoupon(members[mi].openid, couponData).catch(function () {})
          }
          console.log('[teamService] 🎁 搭子奖励发放 | teamId:', teamId, '| tier:', tier, '| 人数:', members.length)
        }
      }
    }
  }

  await db.collection('teams').doc(teamId).update({ data: updateData })
  console.log('[teamService] checkin ok | teamId:', teamId, '| openid:', openid, '| today:', todayList.length, '/', totalMembers)

  // ★ 实时提醒队友：打卡后给其他成员发订阅消息（一次性订阅额度，43101 静默跳过，失败不影响打卡）
  try {
    await _notifyTeammates(team, openid, todayList.length)
  } catch (notifyErr) {
    console.warn('[teamService] 搭子实时提醒失败(不影响打卡):', notifyErr.message)
  }

  return { ok: true, streak: streak }
}

/** ★ 打卡后实时提醒其他成员（复用「待办事项提醒」模板，字段：thing4/time23/time2/number16） */
async function _notifyTeammates(team, checkedOpenid, checkedCount) {
  var now = new Date()
  var timeStr = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')

  var members = team.members || []
  for (var i = 0; i < members.length; i++) {
    var m = members[i]
    if (!m || !m.openid || m.openid === checkedOpenid) continue
    try {
      var result = await cloud.openapi.subscribeMessage.send({
        touser: m.openid,
        templateId: 'Xu9X7CjpqG1dNNivxsZZDa6Zqc-ipi6Dav8RzUzovUI',
        page: 'pages/team/team',
        data: {
          thing4: { value: '你的搭子已完成打卡，今日全队更近了' },
          time23: { value: timeStr },
          time2: { value: '今天 ' + timeStr },
          number16: { value: String(checkedCount) }
        }
      })
      if (result && result.errCode !== 0 && result.errCode !== 43101) {
        console.warn('[teamService] 搭子提醒返回非0 openid:', m.openid, 'errCode:', result.errCode)
      }
    } catch (sendErr) {
      if (sendErr.errCode !== 43101) {
        console.warn('[teamService] 搭子提醒发送异常 openid:', m.openid, 'errCode:', sendErr.errCode, 'msg:', sendErr.errMsg)
      }
    }
    // 限速（200ms），避免触发订阅消息频率限制
    await new Promise(function (r) { setTimeout(r, 200) })
  }
}

/** 查询我的队伍状态 */
async function _getMyTeam(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) {
    // 队伍已被删除/解散，清理索引
    await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})
    return { ok: false, error: '无队伍' }
  }
  var team = teamRes.data

  var today = _formatDate(Date.now())
  var checkins = team.checkins || {}
  var todayChecked = checkins[today] || []

  return {
    ok: true,
    team: {
      teamId: teamId,
      teamName: team.teamName || '',
      leaderOpenid: team.leaderOpenid || '',
      members: team.members || [],
      checkins: checkins,
      currentStreak: team.currentStreak || 0,
      lastCheckinDate: team.lastCheckinDate || '',
      todayChecked: todayChecked,
      myOpenid: openid
    }
  }
}

/** 退出队伍 */
async function _quit(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) {
    // 队伍已不存在，直接清索引
    await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})
    return { ok: true }
  }
  var team = teamRes.data

  var members = (team.members || []).filter(function (m) { return m.openid !== openid })

  if (members.length === 0) {
    // 只剩自己 → 解散队伍
    await db.collection('teams').doc(teamId).remove().catch(function () {})
  } else {
    var updateData = { members: members }
    // 队长退出 → 移交给 members[0]
    if (team.leaderOpenid === openid) {
      updateData.leaderOpenid = members[0].openid
    }
    await db.collection('teams').doc(teamId).update({ data: updateData })
  }

  // 清 user_teams 索引
  await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})

  console.log('[teamService] quit ok | teamId:', teamId, '| openid:', openid)
  return { ok: true }
}

/** 邀请信息（校验人数） */
async function _invite(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var members = team.members || []
  if (members.length >= MAX_MEMBERS) return { ok: false, error: '队伍已满' }

  return { ok: true, teamId: teamId, teamName: team.teamName || '', memberCount: members.length }
}

/** YYYY-MM-DD */
function _formatDate(ts) {
  var d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** lastDate 是否是 today 的昨天 */
function _isYesterday(lastDate, today) {
  if (!lastDate) return false
  var t = new Date(today + 'T00:00:00')
  t.setDate(t.getDate() - 1)
  var y = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  return lastDate === y
}

/**
 * ★ 给成员写入会员奖励 coupon（upsert membership 集合）
 * 客户端 checkMembership 同步时读取 coupon → 弹窗领取 → grantVipDays 兑现
 */
async function _grantMemberCoupon(openid, couponData) {
  try {
    var recRes = await db.collection('membership').where({ openid: openid }).limit(1).get()
    if (recRes.data && recRes.data.length > 0) {
      await db.collection('membership').doc(recRes.data[0]._id).update({
        data: { coupon: couponData, updatedAt: db.serverDate() }
      })
    } else {
      await db.collection('membership').add({
        data: {
          openid: openid,
          level: 'free',
          expireAt: 0,
          bankUnlocks: {},
          shareUnlocks: 0,
          coupon: couponData,
          createdAt: db.serverDate(),
          updatedAt: db.serverDate()
        }
      })
    }
    return { ok: true }
  } catch (e) {
    console.warn('[teamService] grant coupon fail:', openid, e.message)
    return { ok: false, error: e.message }
  }
}
