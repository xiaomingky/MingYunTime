<script setup>
import qishuiIcon from '../assets/platform-icons/qishui.png'
import qqIcon from '../assets/platform-icons/qq.png'
import kugouIcon from '../assets/platform-icons/kugou.png'
import neteaseIcon from '../assets/platform-icons/netease.png'

defineProps({ platform: { type: String, required: true } })

const platformIcons = {
  qishui: qishuiIcon,
  qq: qqIcon,
  kugou: kugouIcon,
  netease: neteaseIcon
}
</script>

<template>
  <img class="platform-music-icon" :src="platformIcons[platform] || neteaseIcon" alt="" aria-hidden="true" />
</template>

<style scoped>
.platform-music-icon {
  display: block;
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  border-radius: 5px;
  object-fit: contain;
}
</style>
