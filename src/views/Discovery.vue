<script setup>
import SongVipBadge from '../components/SongVipBadge.vue'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import request, {
  getBanner, 
  getPersonalizedPlaylist, 
  getNewSongs,
  getTopPlaylist,
  getToplist,
  getTopArtists,
  getTopSongs,
  getHotDjRadios,
  getDjRadioPrograms,
  getDjRadioCategories
} from '../api'
import { usePlayerStore } from '../store/player'
import { useUserStore } from '../store/user'
import { ChevronRight, Play, User, RefreshCw, Radio, ArrowLeft, LoaderCircle } from 'lucide-vue-next'
import SongActionsMenu from '../components/SongActionsMenu.vue'
import DiscoveryFeature from '../components/DiscoveryFeature.vue'
import DiscoveryPlaylistShelf from '../components/DiscoveryPlaylistShelf.vue'
import { useDiscoveryPlayback } from '../composables/useDiscoveryPlayback'

const router = useRouter()
const playerStore = usePlayerStore()
const userStore = useUserStore()
const { pendingPlaylist, play: playFeatured, cancel: cancelFeatured } = useDiscoveryPlayback(async ({ id }) => {
  const result = await request.get('/playlist/track/all', { params: { id, limit: 100, offset: 0 } })
  if (!Array.isArray(result?.songs)) throw new Error('无法加载歌单歌曲')
  return result.songs
})

const banners = ref([])
const recommended = ref([])
const topPlaylists = ref([])
const recommendedSongs = ref([])
const latestSongs = ref([])
const rankLists = ref([])
const artists = ref([])
const djRadios = ref([])
const djRadioCategories = ref([])
const selectedRadioCategory = ref(3)
const djPrograms = ref([])
const selectedRadio = ref(null)
const radioLoading = ref(false)
const activeTab = ref('recommend')
const tabs = [
  { id: 'recommend', label: '为你推荐' }, { id: 'playlist', label: '歌单' },
  { id: 'rank', label: '排行榜' }, { id: 'artist', label: '歌手' }, { id: 'new', label: '最新音乐' }, { id: 'radio', label: '电台' }
]
const playlists = computed(() => activeTab.value === 'recommend' ? recommended.value : topPlaylists.value)
const newSongs = computed(() => activeTab.value === 'recommend' ? recommendedSongs.value : latestSongs.value)
const loading = ref(false)
const refreshing = ref(false)
const failed = ref(false)
const hasContent = computed(() => {
  if (activeTab.value === 'recommend') return recommended.value.length || recommendedSongs.value.length || banners.value.length
  if (activeTab.value === 'playlist') return topPlaylists.value.length
  if (activeTab.value === 'rank') return rankLists.value.length
  if (activeTab.value === 'artist') return artists.value.length
  if (activeTab.value === 'radio') return selectedRadio.value ? djPrograms.value.length : djRadios.value.length
  return latestSongs.value.length
})
let revision = 0

const fetchData = async (forceRefresh = false) => {
  const requestId = ++revision
  const tab = activeTab.value
  loading.value = true
  failed.value = false
  try {
    if (tab === 'recommend') {
      const [lists, songs, promotions] = await Promise.allSettled([
        getPersonalizedPlaylist(10), getNewSongs(12),
        !forceRefresh && banners.value.length ? null : getBanner()
      ])
      if (requestId !== revision) return
      const listEntries = lists.value?.result || lists.value?.playlists
      const songEntries = songs.value?.result || songs.value?.data
      if (Array.isArray(listEntries)) recommended.value = listEntries
      if (Array.isArray(songEntries)) recommendedSongs.value = songEntries
      if (Array.isArray(promotions.value?.banners)) banners.value = promotions.value.banners.filter(banner => banner.imageUrl)
      failed.value = [lists, songs, promotions].some(result => result.status === 'rejected' || Number(result.value?.code) >= 400)
    } else if (tab === 'radio') {
      if (!selectedRadio.value) {
        const [categoryResult, result] = await Promise.all([
          djRadioCategories.value.length ? Promise.resolve(null) : getDjRadioCategories(),
          getHotDjRadios(30, 0, selectedRadioCategory.value)
        ])
        if (requestId !== revision) return
        if (Array.isArray(categoryResult?.categories)) djRadioCategories.value = categoryResult.categories.filter(category => category?.id && category?.name)
        djRadios.value = Array.isArray(result?.djRadios) ? result.djRadios : []
        failed.value = !Array.isArray(result?.djRadios)
      } else {
        const result = await getDjRadioPrograms(selectedRadio.value.id, 50, 0)
        if (requestId !== revision) return
        djPrograms.value = Array.isArray(result?.programs) ? result.programs : []
        failed.value = !Array.isArray(result?.programs)
      }
    } else {
      const requests = {
        playlist: [() => getTopPlaylist('全部', 20), topPlaylists, result => result?.playlists || result?.result],
        rank: [getToplist, rankLists, result => result?.list],
        artist: [() => getTopArtists(30), artists, result => result?.artists],
        new: [() => getTopSongs(0), latestSongs, result => Array.isArray(result?.data) ? result.data.slice(0, 30) : result?.result]
      }
      const [request, items, extract] = requests[tab]
      const result = await request()
      if (requestId !== revision) return
      const entries = extract(result)
      if (Array.isArray(entries)) items.value = entries
      else if (Number(result?.code) >= 400) failed.value = true
    }
  } catch {
    if (requestId === revision) failed.value = true
  } finally {
    if (requestId === revision) loading.value = false
  }
}

const refreshCount = ref(0)
const refreshData = async () => {
    refreshCount.value++
    refreshing.value = true
    try {
        await fetchData(true)
        if (userStore.isLoggedIn && userStore.profile?.userId) {
            await userStore.fetchUserPlaylists(userStore.profile.userId)
        }
        await playerStore.fetchAudioDevices()
    } finally {
        refreshCount.value--
        if (refreshCount.value <= 0) {
            refreshing.value = false
            refreshCount.value = 0
        }
    }
}

defineExpose({ refreshData })

const goToPlaylist = (id) => {
  router.push(`/playlist/${id}`)
}

const goToArtist = (id) => {
  // router.push(`/artist/${id}`)
  console.log('Go to artist:', id)
}
const openRadio = async radio => {
  selectedRadio.value = radio
  djPrograms.value = []
  const requestId = ++revision
  radioLoading.value = true
  failed.value = false
  try {
    const result = await getDjRadioPrograms(radio.id, 50, 0)
    if (requestId !== revision) return
    djPrograms.value = Array.isArray(result?.programs) ? result.programs : []
    failed.value = !Array.isArray(result?.programs)
  } catch {
    if (requestId === revision) failed.value = true
  } finally {
    if (requestId === revision) radioLoading.value = false
  }
}
const selectRadioCategory = category => {
  selectedRadioCategory.value = Number(category.id)
  djRadios.value = []
  fetchData()
}
const closeRadio = () => {
  selectedRadio.value = null
  djPrograms.value = []
  fetchData()
}
const playProgram = program => {
  if (!program.mainSong?.id) return
  const songs = djPrograms.value.map(item => item.mainSong).filter(song => song?.id)
  playerStore.playNow(program.mainSong, songs)
}

watch(activeTab, () => {
    cancelFeatured()
    fetchData()
})

watch(() => userStore.playlistChanged, () => {
    refreshData()
})

onMounted(() => {
  fetchData()
})
onBeforeUnmount(() => { revision++ })
</script>

<template>
  <main class="content discovery-page" :aria-busy="loading">
    <div class="scroll-content">
      <header class="discovery-heading">
        <h1>发现音乐</h1>
        <button type="button" class="discovery-refresh" :disabled="refreshing" aria-label="刷新发现音乐" title="刷新" @click="refreshData">
          <RefreshCw :size="17" :class="{ 'discovery-spinning': refreshing }" />
        </button>
      </header>
      <nav class="discovery-tabs" aria-label="发现音乐分类">
        <button v-for="tab in tabs" :key="tab.id" type="button" :aria-pressed="activeTab === tab.id" @click="activeTab = tab.id">{{ tab.label }}</button>
      </nav>
      <DiscoveryFeature v-if="activeTab === 'recommend' && recommended.length" :playlists="recommended" source="网易云音乐"
        :pending-playlist="pendingPlaylist"
        @open="goToPlaylist($event.id)" @play-playlist="playFeatured"
        @play="playerStore.playNow(recommendedSongs[0], recommendedSongs)" @browse="activeTab = 'playlist'" />
      <div v-if="activeTab !== 'radio' && loading && !hasContent" class="discovery-status" role="status">正在加载音乐…</div>
      <div v-else-if="activeTab !== 'radio' && failed" class="discovery-status" role="status">部分内容加载失败 <button type="button" @click="refreshData">重试</button></div>
      <div v-else-if="activeTab !== 'radio' && !hasContent" class="discovery-status">暂无推荐内容</div>

      <section v-if="activeTab === 'radio'" class="dj-radio-section">
        <header class="discovery-section-heading">
          <button v-if="selectedRadio" type="button" class="dj-radio-back" @click="closeRadio"><ArrowLeft :size="16" />全部电台</button>
          <h2>{{ selectedRadio?.name || '热门电台' }}</h2>
          <span v-if="selectedRadio" class="dj-radio-owner">{{ selectedRadio.dj?.nickname || selectedRadio.dj?.name || '' }}</span>
        </header>
        <nav v-if="!selectedRadio && djRadioCategories.length" class="dj-radio-categories" aria-label="电台分类">
          <button v-for="category in djRadioCategories" :key="category.id" type="button" :aria-pressed="selectedRadioCategory === Number(category.id)" @click="selectRadioCategory(category)">{{ category.name }}</button>
        </nav>
        <div v-if="radioLoading || (loading && !hasContent)" class="discovery-status" role="status"><LoaderCircle class="discovery-spinning" :size="17" />正在加载电台…</div>
        <div v-else-if="failed" class="discovery-status">电台暂时无法加载 <button type="button" @click="fetchData">重试</button></div>
        <div v-else-if="!selectedRadio" class="dj-radio-grid">
          <button v-for="radio in djRadios" :key="radio.id" type="button" class="dj-radio-card" @click="openRadio(radio)">
            <span class="dj-radio-cover"><img v-if="radio.picUrl" :src="radio.picUrl" :alt="''" loading="lazy" /><Radio :size="25" /></span>
            <span class="dj-radio-copy"><strong>{{ radio.name }}</strong><small>{{ radio.dj?.nickname || radio.dj?.name || '网易云电台' }}</small><small>{{ Number(radio.programCount || 0).toLocaleString('zh-CN') }} 期节目</small></span>
            <ChevronRight :size="17" />
          </button>
        </div>
        <div v-else class="dj-program-list">
          <button v-for="program in djPrograms" :key="program.id" type="button" class="dj-program-row" :disabled="!program.mainSong?.id" @click="playProgram(program)">
            <span class="dj-program-play"><Play v-if="program.mainSong?.id" :size="15" fill="currentColor" /><Radio v-else :size="15" /></span>
            <span class="dj-program-copy"><strong>{{ program.name }}</strong><small>{{ program.dj?.nickname || selectedRadio.dj?.nickname || '电台节目' }} · {{ program.createTime ? new Date(program.createTime).toLocaleDateString('zh-CN') : '' }}</small></span>
            <span v-if="program.mainSong?.dt" class="dj-program-duration">{{ Math.floor(program.mainSong.dt / 60000) }}:{{ String(Math.floor(program.mainSong.dt / 1000) % 60).padStart(2, '0') }}</span>
          </button>
          <p v-if="!djPrograms.length" class="discovery-status">该电台暂未提供可播放节目</p>
        </div>
      </section>

      <DiscoveryPlaylistShelf v-if="activeTab === 'recommend' || activeTab === 'playlist'" :playlists="playlists"
        :title="activeTab === 'recommend' ? '推荐歌单' : '热门歌单'" :pending-playlist="pendingPlaylist" :can-browse="activeTab === 'recommend'"
        @open="goToPlaylist($event.id)" @play="playFeatured" @browse="activeTab = 'playlist'" />

      <template v-if="activeTab === 'recommend'">
        <section v-if="newSongs.length" class="new-songs-section">
          <header class="discovery-section-heading"><h2>新歌速递</h2><button type="button" @click="activeTab = 'new'">查看全部 <ChevronRight :size="15" /></button></header>
          <div class="new-songs-grid">
            <div v-for="(item, index) in newSongs" :key="item.id" class="song-item" @click="playerStore.handleSongClick(item, newSongs, $event)">
              <div class="song-rank">{{ index + 1 < 10 ? '0' + (index + 1) : index + 1 }}</div>
              <div class="song-thumb">
                <img :src="item.picUrl" />
                <div class="thumb-play">
                  <Play :size="10" fill="#EC4141" color="#EC4141" />
                </div>
              </div>
              <div class="song-info-mini" v-if="item.song">
                <div class="mini-name">{{ item.name }}<SongVipBadge :song="item" platform="netease" /></div>
                <div class="mini-artist">{{ item.song.artists ? item.song.artists.map(a => a.name).join('/') : '未知歌手' }}</div>
              </div>
              <div class="song-info-mini" v-else>
                <div class="mini-name">{{ item.name }}<SongVipBadge :song="item" platform="netease" /></div>
                <div class="mini-artist">{{ item.artists ? item.artists.map(a => a.name).join('/') : '未知歌手' }}</div>
              </div>
              <SongActionsMenu :song="item" :list="newSongs" compact />
            </div>
          </div>
        </section>
      </template>

      <section v-if="activeTab === 'recommend' && banners.length" class="promotion-section">
        <header class="discovery-section-heading"><h2>音乐资讯</h2></header>
        <div class="promotion-shelf">
          <img v-for="banner in banners" :key="banner.imageUrl" :src="banner.imageUrl" :alt="banner.typeTitle || '网易云音乐资讯'" loading="lazy" @error="$event.target.hidden = true" />
        </div>
      </section>

      <!-- Rank Tab Content -->
      <template v-if="activeTab === 'rank' && rankLists.length">
        <section class="rank-section">
            <h2 class="section-title">官方榜</h2>
            <div class="rank-grid">
                <div v-for="item in rankLists.slice(0, 4)" :key="item.id" class="rank-card" @click="goToPlaylist(item.id)">
                    <div class="rank-cover">
                        <img :src="item.coverImgUrl" alt="" loading="lazy" />
                        <span class="cover-open"><ChevronRight :size="19" /></span>
                    </div>
                    <div class="rank-details">
                        <div v-for="(track, idx) in item.tracks" :key="idx" class="rank-track">
                             <span class="idx">{{ idx + 1 }}</span>
                             <span class="name">{{ track.first }}</span>
                             <span class="artist">- {{ track.second }}</span>
                        </div>
                    </div>
                </div>
            </div>
        </section>
      </template>

      <!-- Artist Tab Content -->
      <template v-if="activeTab === 'artist'">
        <section class="artist-section">
            <div class="artist-grid">
                <div v-for="item in artists" :key="item.id" class="artist-card" @click="goToArtist(item.id)">
                    <div class="artist-avatar">
                        <img :src="item.img1v1Url || item.picUrl" />
                    </div>
                    <div class="artist-name">{{ item.name }}</div>
                </div>
            </div>
        </section>
      </template>

      <!-- New Music Tab Content -->
      <template v-if="activeTab === 'new'">
        <section class="new-music-section">
            <div class="new-songs-grid">
                 <div v-for="(item, index) in newSongs" :key="item.id" class="song-item" @click="playerStore.handleSongClick(item, newSongs, $event)">
                    <div class="song-rank">{{ index + 1 < 10 ? '0' + (index + 1) : index + 1 }}</div>
                    <div class="song-thumb">
                        <img :src="item.album?.picUrl || item.picUrl" />
                        <div class="thumb-play">
                            <Play :size="10" fill="#EC4141" color="#EC4141" />
                        </div>
                    </div>
                    <div class="song-info-mini">
                        <div class="mini-name">{{ item.name }}<SongVipBadge :song="item" platform="netease" /></div>
                        <div class="mini-artist">{{ item.artists ? item.artists.map(a => a.name).join('/') : (item.ar ? item.ar.map(a => a.name).join('/') : '未知歌手') }}</div>
                    </div>
                    <SongActionsMenu :song="item" :list="newSongs" compact />
                </div>
            </div>
        </section>
      </template>
    </div>
  </main>
</template>

<style scoped>
.content { height: 100%; overflow: hidden; background: var(--discovery-bg); color: var(--discovery-text); }
.scroll-content { height: 100%; overflow-y: auto; padding: var(--discovery-padding); container-type: inline-size; }
.discovery-refresh { margin-left: auto; }
.cover-open {
    position: absolute; right: 9px; bottom: 9px; display: grid; place-items: center;
    width: 35px; height: 35px; border-radius: 50%; background: #f7f5f3; color: #1c1b1e;
    opacity: 0; transform: translateY(7px) scale(.9); transition: opacity .24s, transform .29s var(--motion-ease);
}
.rank-card:hover .cover-open { opacity: 1; transform: none; }
.section-title { font-size: 20px; margin-bottom: 15px; }
.dj-radio-section { margin: 22px 0 36px; }
.dj-radio-section .discovery-section-heading { display: flex; align-items: center; gap: 14px; }
.dj-radio-section .discovery-section-heading h2 { margin: 0; font-size: 22px; }
.dj-radio-back { display: inline-flex; align-items: center; gap: 6px; padding: 8px 11px; border: 1px solid var(--editorial-line); border-radius: 999px; background: var(--editorial-rail); color: var(--editorial-muted); font: inherit; cursor: pointer; }
.dj-radio-back:hover { color: var(--editorial-text); background: var(--editorial-raised); }
.dj-radio-owner { color: var(--editorial-muted); font-size: 12px; }
.dj-radio-categories { display: flex; gap: 8px; margin: 0 0 18px; overflow-x: auto; scrollbar-width: thin; }
.dj-radio-categories button { flex: 0 0 auto; padding: 7px 13px; border: 1px solid var(--editorial-line); border-radius: 999px; background: var(--editorial-rail); color: var(--editorial-muted); font: inherit; font-size: 12px; cursor: pointer; transition: color .18s, background-color .18s, border-color .18s; }
.dj-radio-categories button:hover { color: var(--editorial-text); background: var(--editorial-raised); }
.dj-radio-categories button[aria-pressed="true"] { border-color: color-mix(in srgb, var(--editorial-accent) 42%, var(--editorial-line)); background: color-mix(in srgb, var(--editorial-accent) 13%, var(--editorial-rail)); color: var(--editorial-accent); }
.dj-radio-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dj-radio-card, .dj-program-row { display: flex; align-items: center; min-width: 0; gap: 13px; padding: 13px; border: 1px solid var(--editorial-line); border-radius: 13px; background: var(--editorial-rail); color: var(--editorial-text); text-align: left; cursor: pointer; transition: border-color .2s, background-color .2s, transform .2s; }
.dj-radio-card:hover, .dj-program-row:not(:disabled):hover { border-color: color-mix(in srgb, var(--editorial-accent) 45%, var(--editorial-line)); background: var(--editorial-raised); transform: translateY(-1px); }
.dj-radio-cover { position: relative; display: grid; place-items: center; flex: 0 0 64px; width: 64px; aspect-ratio: 1; overflow: hidden; border-radius: 9px; background: var(--editorial-raised); color: var(--editorial-muted); }
.dj-radio-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.dj-radio-copy, .dj-program-copy { display: grid; gap: 5px; min-width: 0; flex: 1; }
.dj-radio-copy strong, .dj-program-copy strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.dj-radio-copy small, .dj-program-copy small, .dj-program-duration { color: var(--editorial-muted); font-size: 11px; }
.dj-program-list { display: grid; gap: 2px; }
.dj-program-row { width: 100%; border-color: transparent; border-radius: 8px; background: transparent; }
.dj-program-row:disabled { cursor: default; opacity: .62; }
.dj-program-play { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 50%; background: color-mix(in srgb, var(--editorial-accent) 12%, var(--editorial-rail)); color: var(--editorial-accent); }
.dj-program-duration { min-width: 38px; text-align: right; font-variant-numeric: tabular-nums; }
.promotion-shelf { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(230px,35%); gap: 12px; overflow-x: auto; scroll-snap-type: x proximity; }
.promotion-shelf img { width: 100%; border-radius: 8px; scroll-snap-align: start; }
.new-songs-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 15px;
}

.song-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.2s;
}

.song-item:hover {
  background-color: var(--discovery-raised);
}

.song-rank {
  font-size: 13px;
  color: var(--discovery-muted);
  width: 20px;
}

.song-thumb {
  width: 50px;
  height: 50px;
  border-radius: 4px;
  overflow: hidden;
  position: relative;
  flex-shrink: 0;
}

.song-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb-play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 22px;
  height: 22px;
  background: rgba(255,255,255,0.9);
  color: #171719;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.song-info-mini {
  flex: 1;
  overflow: hidden;
}

.song-item > .song-actions-menu {
  opacity: 0;
  transition: opacity 0.15s ease;
}

.song-item:hover > .song-actions-menu,
.song-item:focus-within > .song-actions-menu {
  opacity: 1;
}

.mini-name {
  font-size: 14px;
  color: var(--discovery-text);
  margin-bottom: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-artist {
  font-size: 12px;
  color: var(--discovery-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 700px) {
  .song-item > .song-actions-menu {
    opacity: 1;
  }
}
@media (max-width: 900px) { .dj-radio-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .dj-radio-grid { grid-template-columns: 1fr; } }

/* Rank section styles */
.rank-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 20px;
}

.rank-card {
    display: flex;
    gap: 30px;
    padding: 10px;
    border-radius: 10px;
    cursor: pointer;
    transition: background 0.2s;
}

.rank-card:hover {
    background: var(--discovery-raised);
}

.rank-cover {
    width: 150px;
    height: 150px;
    border-radius: 8px;
    overflow: hidden;
    position: relative;
    flex-shrink: 0;
}

.rank-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.rank-details {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 15px;
}

.rank-track {
    font-size: 14px;
    display: flex;
    gap: 10px;
    align-items: center;
}

.rank-track .idx {
    font-weight: bold;
    color: var(--primary-color);
}

.rank-track .artist {
    color: var(--discovery-muted);
    font-size: 12px;
}

/* Artist section styles */
.artist-grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 20px;
}

.artist-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    cursor: pointer;
}

.artist-avatar {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    overflow: hidden;
    border: 1px solid var(--border-color);
}

.artist-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.3s;
}

.artist-card:hover img {
    transform: scale(1.1);
}

.artist-name {
    font-size: 14px;
    color: var(--discovery-text);
}
@container (max-width: 760px) {
    .new-songs-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .artist-grid { grid-template-columns: repeat(4,minmax(0,1fr)); }
}
@container (max-width: 480px) {
    .new-songs-grid { grid-template-columns: minmax(0,1fr); }
    .artist-grid { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .rank-cover { width: 90px; height: 90px; }
    .rank-card { gap: 12px; }
}
</style>
