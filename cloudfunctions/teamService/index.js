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
  }

  await db.collection('teams').doc(teamId).update({ data: updateData })
  console.log('[teamService] checkin ok | teamId:', teamId, '| openid:', openid, '| today:', todayList.length, '/', totalMembers)
  return { ok: true, streak: streak }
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
