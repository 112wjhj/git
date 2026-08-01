Component({
  properties: {
    show: { type: Boolean, value: false },
    detailData: { type: Array, value: [] }
  },

  methods: {
    onClose() {
      this.triggerEvent('close')
    },
    noop() {}
  }
})
