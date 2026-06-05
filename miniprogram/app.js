// app.js
App({
  onLaunch: function () {
    this.globalData = {
      env: '',
      hasStudyPlan: false,
      todayTasks: null
    };
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }
  },
})
