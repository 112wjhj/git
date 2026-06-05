Component({
  properties: {
    seconds: {
      type: Number,
      value: 300,
      observer: 'resetTimer'
    },
    label: {
      type: String,
      value: ''
    },
    autoStart: {
      type: Boolean,
      value: true
    }
  },

  data: {
    formattedTime: '05:00',
    isUrgent: false,
    remaining: 300,
    isRunning: false
  },

  lifetimes: {
    attached() {
      if (this.properties.autoStart) {
        this.startTimer()
      }
    },
    detached() {
      this.stopTimer()
    }
  },

  methods: {
    resetTimer() {
      this.stopTimer()
      const secs = this.properties.seconds
      this.setData({
        remaining: secs,
        formattedTime: this._formatTime(secs),
        isUrgent: false
      })
      if (this.properties.autoStart) {
        this.startTimer()
      }
    },

    startTimer() {
      this.stopTimer()
      this.setData({ isRunning: true })
      this._timer = setInterval(() => {
        const remaining = this.data.remaining - 1
        if (remaining <= 0) {
          this.stopTimer()
          this.setData({
            remaining: 0,
            formattedTime: '00:00',
            isUrgent: false
          })
          this.triggerEvent('finish')
          return
        }
        this.setData({
          remaining,
          formattedTime: this._formatTime(remaining),
          isUrgent: remaining <= 10
        })
        this.triggerEvent('tick', { remaining })
      }, 1000)
    },

    stopTimer() {
      if (this._timer) {
        clearInterval(this._timer)
        this._timer = null
      }
      this.setData({ isRunning: false })
    },

    _formatTime(secs) {
      const m = Math.floor(secs / 60)
      const s = secs % 60
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    }
  }
})
