<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronLeft, RefreshCw, Trophy, Users, Map as MapIcon, CalendarDays } from 'lucide-vue-next'
import { esports } from '../api/esports'
import { esportsProvider } from '../utils/esports-provider'
import EsportsImage from '../components/esports/EsportsImage.vue'
import EsportsMatches from '../components/esports/EsportsMatches.vue'
import '../styles/esports.css'

const route = useRoute(), router = useRouter()
const teamId = computed(() => String(route.params.teamId || ''))
const team = ref(null), loading = ref(true), error = ref('')
let sequence = 0, disposed = false

const recent = computed(() => team.value?.recent || [])
const wins = computed(() => recent.value.filter(row => Number(row.global_state?.t1_score) > Number(row.global_state?.t2_score)).length)
const winRate = computed(() => recent.value.length ? `${Math.round(wins.value / recent.value.length * 100)}%` : '--')

async function load() {
    const token = ++sequence
    loading.value = true; error.value = ''; team.value = null
    try {
        const data = await esports('team-detail', { id: teamId.value })
        if (token !== sequence || disposed) return
        team.value = data
    } catch (e) { if (token === sequence && !disposed) error.value = e.message }
    finally { if (token === sequence && !disposed) loading.value = false }
}
watch([teamId, () => esportsProvider.value], load, { immediate: true })
onBeforeUnmount(() => { disposed = true; sequence++ })
</script>
<template>
    <div class="es-page es-detail-page es-profile-page">
        <header class="es-topline"><button class="es-icon-btn" title="返回赛事中心" @click="router.push({ path:'/entertainment', query:{ game:'csgo', tab:'ranking' } })"><ChevronLeft :size="20" /></button><span>完美世界电竞 / 战队详情</span><button class="es-icon-btn" title="刷新战队" @click="load"><RefreshCw :class="{'es-spin':loading}" :size="17" /></button></header>
        <div v-if="loading" class="es-state"><RefreshCw class="es-spin" :size="24" />加载战队详情</div>
        <div v-else-if="error" class="es-state"><p>{{ error }}</p><button class="es-button" @click="load">重试</button></div>
        <template v-else-if="team">
            <section class="es-profile-banner">
                <div class="es-profile-identity"><EsportsImage :src="team.logo" :alt="team.name" /><div><h1>{{ team.name }}</h1><div class="es-profile-tags"><span>世界排名 <b>#{{ team.rank || '--' }}</b></span><span>VRS 积分 <b>{{ team.score ?? '--' }}</b></span><span>HLTV <b>#{{ team.hltv_rank || '--' }}</b></span></div></div></div>
                <div class="es-profile-summary"><div><Users :size="18" /><span>阵容<b>{{ team.roster.length }} 人</b></span></div><div><Trophy :size="18" /><span>近期胜率<b>{{ winRate }}</b></span></div><div><CalendarDays :size="18" /><span>近期比赛<b>{{ recent.length }} 场</b></span></div><div><MapIcon :size="18" /><span>地图记录<b>{{ team.maps.length }} 张</b></span></div></div>
            </section>
            <div class="es-profile-grid">
                <section class="es-analysis-card">
                    <header class="es-section-title"><h3><Users :size="18" />战队阵容</h3><span>主力 / 教练</span></header>
                    <div class="es-event-grid">
                        <button v-for="player in team.roster" :key="player.id" class="es-event-card" @click="router.push(`/entertainment/csgo/player/${player.id}`)">
                            <EsportsImage :src="player.image" :alt="player.name" />
                            <span><strong>{{ player.name }}</strong><small>{{ [player.country, player.rating ? `Rating ${player.rating}` : '', player.maps ? `${player.maps} 图` : ''].filter(Boolean).join(' · ') || '选手' }}</small></span>
                        </button>
                    </div>
                    <p v-if="!team.roster.length" class="es-empty-small">暂未公布阵容</p>
                </section>
                <section class="es-analysis-card">
                    <header class="es-section-title"><h3><Trophy :size="18" />战队荣誉</h3><span>{{ team.honors.length }} 项</span></header>
                    <ol class="es-profile-honors">
                        <li v-for="honor in team.honors" :key="honor.id"><EsportsImage :src="honor.logo" :alt="honor.name" /><span><b>{{ honor.name }}</b><small>{{ honor.date }}</small></span><em :class="{ champion: honor.rank === '冠军' }">{{ honor.rank }}</em></li>
                    </ol>
                    <p v-if="!team.honors.length" class="es-empty-small">暂无荣誉记录</p>
                </section>
            </div>
            <section class="es-profile-section">
                <header class="es-section-title"><h3><MapIcon :size="18" />地图数据</h3><span>近期地图表现</span></header>
                <div class="es-table-scroll">
                    <table class="es-table"><thead><tr><th>地图</th><th>胜率</th><th>PICK</th><th>BAN</th><th>战绩</th><th>总回合</th></tr></thead><tbody><tr v-for="map in team.map_overview" :key="map.name"><td>{{ map.name || '--' }}</td><td>{{ map.win_rate || '--' }}</td><td>{{ map.picks || '--' }}</td><td>{{ map.bans || '--' }}</td><td>{{ map.record || '--' }}</td><td>{{ map.rounds || '--' }}</td></tr></tbody></table>
                </div>
                <p v-if="!team.map_overview.length" class="es-empty-small">暂无地图数据</p>
            </section>
            <section class="es-profile-section">
                <header class="es-section-title"><h3><CalendarDays :size="18" />近期比赛</h3><span>最近 {{ recent.length }} 场</span></header>
                <EsportsMatches :rows="recent" game="csgo" />
                <p v-if="!recent.length" class="es-empty-small">暂无近期比赛</p>
            </section>
        </template>
    </div>
</template>
