<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronLeft, RefreshCw, Trophy, Crosshair, Users, Activity } from 'lucide-vue-next'
import { esports } from '../api/esports'
import { esportsProvider } from '../utils/esports-provider'
import EsportsImage from '../components/esports/EsportsImage.vue'
import '../styles/esports.css'

const route = useRoute(), router = useRouter()
const playerId = computed(() => String(route.params.playerId || ''))
const player = ref(null), loading = ref(true), error = ref('')
let sequence = 0, disposed = false

const average = computed(() => player.value?.avg || [])
const roles = computed(() => player.value?.roles || [])
const top20 = computed(() => player.value?.top20 || [])
const career = computed(() => (player.value?.career || []).filter(row => (row.honors || []).length))

async function load() {
    const token = ++sequence
    loading.value = true; error.value = ''; player.value = null
    try {
        const data = await esports('player-detail', { id: playerId.value })
        if (token !== sequence || disposed) return
        player.value = data
    } catch (e) { if (token === sequence && !disposed) error.value = e.message }
    finally { if (token === sequence && !disposed) loading.value = false }
}
watch([playerId, () => esportsProvider.value], load, { immediate: true })
onBeforeUnmount(() => { disposed = true; sequence++ })
</script>
<template>
    <div class="es-page es-detail-page es-profile-page">
        <header class="es-topline"><button class="es-icon-btn" title="返回赛事中心" @click="router.push({ path:'/entertainment', query:{ game:'csgo', tab:'ranking' } })"><ChevronLeft :size="20" /></button><span>完美世界电竞 / 选手详情</span><button class="es-icon-btn" title="刷新选手" @click="load"><RefreshCw :class="{'es-spin':loading}" :size="17" /></button></header>
        <div v-if="loading" class="es-state"><RefreshCw class="es-spin" :size="24" />加载选手详情</div>
        <div v-else-if="error" class="es-state"><p>{{ error }}</p><button class="es-button" @click="load">重试</button></div>
        <template v-else-if="player">
            <section class="es-profile-banner es-player-banner">
                <div class="es-profile-identity"><EsportsImage :src="player.image" :alt="player.name" /><div><span class="es-kicker">{{ player.country || 'COUNTER-STRIKE' }}</span><h1>{{ player.name }}</h1><p class="es-profile-realname">{{ player.real_name || '选手资料' }}</p><div class="es-profile-tags"><span v-if="player.team" class="es-profile-team" @click="router.push(`/entertainment/csgo/team/${player.team.id}`)"><EsportsImage :src="player.team.logo" />{{ player.team.name }}</span><span v-if="player.prize">赛事奖金 <b>{{ player.prize }}</b></span><span v-if="player.major_winner">Major 冠军 <b>{{ player.major_winner }} 次</b></span><span v-if="player.map_count">地图数 <b>{{ player.map_count }}</b></span></div></div></div>
                <div class="es-profile-summary"><div><Activity :size="18" /><span>CT Rating<b>{{ player.side_ratings?.ct || '--' }}</b></span></div><div><Activity :size="18" /><span>T Rating<b>{{ player.side_ratings?.t || '--' }}</b></span></div><div><Crosshair :size="18" /><span>Major 冠军<b>{{ player.major_winner || '--' }}</b></span></div><div><Trophy :size="18" /><span>荣誉记录<b>{{ (player.honors || []).length }} 项</b></span></div></div>
            </section>
            <div class="es-profile-grid">
                <section class="es-analysis-card">
                    <header class="es-section-title"><h3><Activity :size="18" />场均数据</h3><span>近三个月</span></header>
                    <div class="es-profile-metrics">
                        <div v-for="item in average" :key="item.key" class="es-profile-metric"><div><span>{{ item.label }}</span><b>{{ item.score ?? '--' }}</b></div><div class="es-profile-bar"><i :style="{ width: `${Math.min(100, Math.max(0, item.percent))}%` }"></i></div><small>{{ item.grade || '—' }}</small></div>
                    </div>
                    <p v-if="!average.length" class="es-empty-small">暂无场均数据</p>
                </section>
                <section class="es-analysis-card">
                    <header class="es-section-title"><h3><Crosshair :size="18" />角色能力</h3><span>同位置对比</span></header>
                    <div class="es-profile-metrics">
                        <div v-for="item in roles" :key="item.key" class="es-profile-metric"><div><span>{{ item.label }}</span><b>{{ item.score ?? '--' }}</b></div><div class="es-profile-bar is-role"><i :style="{ width: `${Math.min(100, Math.max(0, item.percent))}%` }"></i></div></div>
                    </div>
                    <p v-if="!roles.length" class="es-empty-small">暂无角色数据</p>
                </section>
            </div>
            <section v-if="player.teammates.length" class="es-profile-section">
                <header class="es-section-title"><h3><Users :size="18" />现役队友</h3><span>{{ player.team?.name || '' }}</span></header>
                <div class="es-event-grid">
                    <button v-for="mate in player.teammates" :key="mate.id" class="es-event-card" @click="router.push(`/entertainment/csgo/player/${mate.id}`)"><EsportsImage :src="mate.image" :alt="mate.name" /><span><strong>{{ mate.name }}</strong><small>{{ [mate.country, mate.rating ? `Rating ${mate.rating}` : ''].filter(Boolean).join(' · ') || '队友' }}</small></span></button>
                </div>
            </section>
            <section class="es-profile-section">
                <header class="es-section-title"><h3><Trophy :size="18" />生涯荣誉</h3><span>按年份</span></header>
                <div class="es-profile-honor-years">
                    <div v-for="row in career" :key="row.year" class="es-profile-honor-year"><h4>{{ row.year }}</h4><ol class="es-profile-honors"><li v-for="honor in row.honors" :key="`${row.year}-${honor.id}-${honor.name}`"><EsportsImage :src="honor.logo" :alt="honor.name" /><span><b>{{ honor.name }}</b><small>{{ honor.timestamp ? new Date(honor.timestamp).toLocaleDateString('zh-CN') : '' }}</small></span><em :class="{ champion: honor.rank === '冠军' }">{{ honor.rank }}</em></li></ol></div>
                </div>
                <p v-if="!career.length" class="es-empty-small">暂无生涯荣誉</p>
            </section>
            <section v-if="top20.length" class="es-profile-section">
                <header class="es-section-title"><h3><Trophy :size="18" />HLTV Top 20</h3><span>历年名次</span></header>
                <div class="es-profile-top20"><span v-for="(item, index) in top20" :key="index"><em>{{ item }}</em></span></div>
            </section>
        </template>
    </div>
</template>
