<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, Disc3, ListMusic, Mic2, Heart, RefreshCw, Radio, LoaderCircle } from 'lucide-vue-next'
import DiscoveryFeature from '../../components/DiscoveryFeature.vue'
import DiscoveryPlaylistShelf from '../../components/DiscoveryPlaylistShelf.vue'
import { useDiscoveryPlayback } from '../../composables/useDiscoveryPlayback'
import { useMessageStore } from '../../store/message'
import { usePlayerStore } from '../../store/player'
import {
    qqNewDisks, qqPlaylistList,
    qqDigitalAlbums, qqTicketInfo, qqTopLists, qqPlaylistDetail,
    qqRadioLists, qqRadioSongs, normalizeQQAlbum, normalizeQQPlaylist, toQQTrack
} from '../../api/qq'

const router = useRouter()
const messageStore = useMessageStore()
const playerStore = usePlayerStore()
const { pendingPlaylist, play: playFeatured } = useDiscoveryPlayback(async ({ id }) => {
    const result = await qqPlaylistDetail(id)
    if (result?.code !== 0) throw new Error('无法加载 QQ 音乐歌单')
    const info = result.cdlist?.[0] || result.data?.cdlist?.[0]
    return (info?.songlist || []).map(toQQTrack).filter(Boolean)
})

const loading = ref(false)
const newDisks = ref([])
const recommendPlaylists = ref([])
const topLists = ref([])
const digitalAlbums = ref([])
const ticketInfo = ref(null)
const radioGroups = ref([])
const pendingRadio = ref('')
const errors = ref([])
let revision = 0

// 封面加载失败时隐藏 img,显示占位背景
const onImgError = (e) => {
    e.target.style.display = 'none'
    e.target.parentElement.classList.add('img-fallback')
}

const fetchAll = async () => {
    if (loading.value) return
    const requestId = ++revision
    loading.value = true
    errors.value = []
    try {
        const [disksRes, hotRes, digitalRes, ticketRes, topRes, radioRes] = await Promise.allSettled([
            qqNewDisks(10, 1),
            qqPlaylistList({ categoryId: 10000000, limit: 10, page: 1 }),
            qqDigitalAlbums(10, 1),
            qqTicketInfo(),
            qqTopLists(),
            qqRadioLists()
        ])
        if (requestId !== revision) return
        errors.value = [disksRes, hotRes, digitalRes, ticketRes, topRes, radioRes].map((result, index) =>
            result.status === 'rejected' || result.value?.code !== 0 ? ['新碟', '推荐歌单', '数字专辑', '演出票务', '排行榜', '电台'][index] + '加载失败' : '').filter(Boolean)

        if (radioRes.status === 'fulfilled' && radioRes.value?.code === 0) {
            const groups = radioRes.value?.data?.data?.groupList
            radioGroups.value = Array.isArray(groups) ? groups.map(group => ({
                name: String(group.name || '电台'),
                radioList: Array.isArray(group.radioList) ? group.radioList.filter(radio => radio?.radioId && radio?.radioName) : []
            })).filter(group => group.radioList.length) : []
        }

        // 新碟上架
        if (disksRes.status === 'fulfilled' && disksRes.value?.code === 0) {
            const r = disksRes.value
            const albums = r?.new_album?.data?.albums || r?.data?.albums || r?.data?.newDisks || []
            newDisks.value = albums.slice(0, 10).map(normalizeQQAlbum).filter(a => a.id)
        }
        // 推荐歌单
        if (hotRes.status === 'fulfilled' && hotRes.value?.code === 0) {
            const r = hotRes.value
            const list = r?.data?.list || r?.list || []
            recommendPlaylists.value = list.slice(0, 10).map(normalizeQQPlaylist).filter(p => p.id)
        }
        // 排行榜
        if (topRes.status === 'fulfilled' && topRes.value?.code === 0) {
            const r = topRes.value
            const list = r?.data?.topList || r?.data?.list || r?.data || []
            topLists.value = (Array.isArray(list) ? list : []).slice(0, 10).map(t => ({
                id: t.topId || t.id || t.topid || '',
                name: t.topName || t.title || t.name || '',
                picUrl: t.frontPicUrl || t.picUrl || t.pic || '',
                description: t.description || t.intro || ''
            })).filter(t => t.id)
        }
        // 数字专辑
        if (digitalRes.status === 'fulfilled' && digitalRes.value?.code === 0) {
            const r = digitalRes.value
            const list = r?.data?.albumList || r?.data?.list || r?.data?.digitalAlbums || []
            digitalAlbums.value = list.slice(0, 10).map(a => {
                const mid = a.albumMID || a.albummid || a.mid || a.id
                return {
                    id: mid,
                    name: a.albumName || a.albumname || a.name || '',
                    picUrl: mid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg` : (a.picurl || a.imgurl || ''),
                    artist: a.singerName || a.singername || '',
                    price: a.price || a.albumPrice || ''
                }
            }).filter(a => a.id)
        }
        // 演出票务
        if (ticketRes.status === 'fulfilled' && ticketRes.value?.code === 0) {
            const r = ticketRes.value
            const t = r?.data?.ticketInfo || r?.data || r
            if (t && (t.title || t.name || (t.list && t.list.length))) {
                ticketInfo.value = {
                    title: t.title || t.name || '演出票务',
                    list: (t.list || t.shows || t.tickets || []).slice(0, 6).map(s => ({
                        id: s.id || s.showId,
                        name: s.name || s.title || s.showName,
                        time: s.showTime || s.time || s.date || '',
                        place: s.place || s.venue || s.city || ''
                    }))
                }
            }
        }
    } catch (e) {
        console.error('[QQ Discovery] fetch error:', e)
        messageStore.error('QQ 音乐数据加载失败')
    } finally {
        if (requestId === revision) loading.value = false
    }
}

const goToAlbum = (albummid) => albummid && router.push(`/qq/album/${albummid}`)
const goToPlaylist = (disstid) => disstid && router.push(`/qq/playlist/${disstid}`)
const playRadio = async radio => {
    const id = String(radio?.radioId || '')
    if (!/^\d+$/.test(id) || pendingRadio.value) return
    pendingRadio.value = id
    try {
        const result = await qqRadioSongs(id, 20)
        const songs = (result?.data?.tracks || []).map(toQQTrack).filter(song => song?.id)
        if (result?.code !== 0 || !songs.length) throw new Error('该 QQ 电台暂时没有可播放歌曲')
        playerStore.playNow(songs[0], songs)
    } catch (error) {
        messageStore.error(error.message || 'QQ 电台暂时无法播放')
    } finally {
        pendingRadio.value = ''
    }
}

onMounted(fetchAll)
onBeforeUnmount(() => revision++)
</script>

<template>
  <div class="qq-page qq-discovery discovery-page" :aria-busy="loading">
    <header class="discovery-heading">
      <h1>发现音乐</h1>
      <button class="discovery-refresh" type="button" :disabled="loading" aria-label="刷新发现音乐" title="刷新" @click="fetchAll"><RefreshCw :size="17" :class="{ 'discovery-spinning': loading }" /></button>
    </header>
    <nav class="qq-quick-nav" aria-label="探索 QQ 音乐"><button @click="router.push('/qq/categories')"><ListMusic :size="17" />分类歌单<ArrowUpRight :size="14" /></button><button @click="router.push('/qq/singers')"><Mic2 :size="17" />歌手广场<ArrowUpRight :size="14" /></button><button @click="router.push('/qq/liked')"><Heart :size="17" />我的喜欢<ArrowUpRight :size="14" /></button></nav>
    <div v-if="errors.length" class="qq-section-error" role="alert">{{ errors.join('；') }}<button :disabled="loading" @click="fetchAll">重新加载</button></div>
    <DiscoveryFeature v-if="recommendPlaylists.length" :playlists="recommendPlaylists" source="QQ 音乐" :pending-playlist="pendingPlaylist"
      @open="goToPlaylist($event.id)" @play-playlist="playFeatured" />
    <div v-if="loading && !recommendPlaylists.length" class="discovery-status" role="status">正在加载音乐…</div>
    <DiscoveryPlaylistShelf :playlists="recommendPlaylists" :pending-playlist="pendingPlaylist" can-browse
      @open="goToPlaylist($event.id)" @play="playFeatured" @browse="router.push('/qq/categories')" />
    <section v-for="group in radioGroups" :key="group.name" class="qq-section qq-radio-section">
      <header class="qq-section-heading"><h2>{{ group.name }}电台</h2></header>
      <div class="qq-radio-shelf">
        <button v-for="radio in group.radioList" :key="radio.radioId" type="button" class="qq-radio-card"
          :disabled="Boolean(pendingRadio)" @click="playRadio(radio)">
          <span class="qq-radio-cover">
            <img v-if="radio.radioImg" :src="radio.radioImg.replace(/^http:/, 'https:')" alt="" loading="lazy" @error="onImgError" />
            <span class="qq-radio-play">
              <LoaderCircle v-if="pendingRadio === String(radio.radioId)" :size="17" class="discovery-spinning" />
              <Radio v-else :size="16" />
            </span>
          </span>
          <strong>{{ radio.radioName }}</strong>
          <small v-if="Number(radio.listenNum) > 0">{{ Number(radio.listenNum).toLocaleString('zh-CN') }} 次收听</small>
        </button>
      </div>
    </section>
    <section v-if="topLists.length" class="qq-section qq-chart-section"><header class="qq-section-heading"><div><h2>排行榜</h2></div><span class="qq-section-caption">排行榜 · 热门趋势</span></header><div class="qq-chart-grid"><button v-for="(t,i) in topLists" :key="t.id" class="qq-chart-card" @click="router.push('/qq/rank/'+t.id)"><span class="qq-chart-number">{{ String(i+1).padStart(2,'0') }}</span><span class="qq-chart-image"><img v-if="t.picUrl" :src="t.picUrl" alt="" loading="lazy" @error="onImgError" /></span><span class="qq-chart-copy"><strong>{{ t.name }}</strong><span>{{ t.description || '打开榜单，发现热门好歌' }}</span></span><ArrowUpRight :size="17" /></button></div></section>
    <section v-if="newDisks.length" class="qq-section"><header class="qq-section-heading"><div><h2>新碟上架</h2></div><Disc3 :size="26" class="qq-section-disc" /></header><div class="qq-album-shelf"><button v-for="a in newDisks" :key="a.id" class="qq-card qq-album-card" @click="goToAlbum(a.id)"><span class="qq-card-img-wrap"><img v-if="a.picUrl" :src="a.picUrl" alt="" loading="lazy" @error="onImgError" /></span><span class="qq-card-name">{{ a.name }}</span><span class="qq-card-meta">{{ a.artist }}</span></button></div></section>
    <section v-if="digitalAlbums.length" class="qq-section qq-digital-section"><header class="qq-section-heading"><div><h2>数字专辑 · 珍藏每一首</h2></div></header><div class="qq-digital-grid"><button v-for="a in digitalAlbums" :key="a.id" class="qq-digital-card" @click="goToAlbum(a.id)"><span class="qq-digital-cover"><img v-if="a.picUrl" :src="a.picUrl" alt="" loading="lazy" @error="onImgError" /></span><span><strong>{{ a.name }}</strong><small>{{ a.artist }}<template v-if="a.price"> · ¥{{ a.price }}</template></small></span><ArrowUpRight :size="17" /></button></div></section>
    <section v-if="ticketInfo?.list?.length" class="qq-section"><header class="qq-section-heading"><div><h2>{{ ticketInfo.title }}</h2></div></header><div class="qq-ticket-list"><article v-for="t in ticketInfo.list" :key="t.id" class="qq-ticket-item"><strong>{{ t.name }}</strong><span>{{ [t.time,t.place].filter(Boolean).join(' · ') }}</span></article></div></section>
    <div v-if="!loading && !recommendPlaylists.length && !newDisks.length && !topLists.length && !digitalAlbums.length && !ticketInfo?.list?.length && !radioGroups.length" class="qq-empty"><Disc3 :size="38" /><p>暂时没有加载到音乐</p><button @click="fetchAll">重新加载</button></div>
  </div>
</template>
<style scoped>
.qq-discovery{height:100%;overflow-y:auto;box-sizing:border-box;padding:var(--discovery-padding);color:var(--discovery-text);container-type:inline-size}.qq-discovery :is(.qq-quick-nav button,.qq-section button,.qq-empty button,.qq-section-error button){font:inherit;color:inherit;cursor:pointer;background:none;border:0;text-align:left}.qq-discovery button:focus-visible{outline:2px solid var(--primary-color);outline-offset:4px}.qq-discovery button:disabled{opacity:.5;cursor:wait}.eyebrow{font-size:10px;font-weight:650;letter-spacing:2px;color:var(--text-secondary);margin:0 0 10px;display:block}.qq-discovery .qq-quick-nav{display:flex;gap:10px;margin:12px 0 16px;flex-wrap:wrap}.qq-quick-nav button{display:flex;gap:10px;align-items:center;font-size:12px;padding:11px 16px;border:1px solid var(--border-color);border-radius:99px;transition:background .2s}.qq-quick-nav button:hover{background:var(--hover-bg)}.qq-quick-nav svg:last-child{margin-left:14px;opacity:.5}.qq-section{margin-bottom:36px}.qq-section-heading{display:flex;align-items:end;justify-content:space-between;gap:14px;margin-bottom:19px}.qq-section-heading h2{margin:0;font-size:21px;letter-spacing:-.4px}.qq-section-heading .eyebrow{font-size:9px;margin-bottom:7px;letter-spacing:1.7px}.qq-section-heading>button{font-size:11px;display:flex;align-items:center;white-space:nowrap;color:var(--text-secondary)}.qq-section-caption{font-size:11px;color:var(--text-secondary)}.qq-album-shelf{display:grid;grid-auto-flow:column;grid-auto-columns:calc((100% - 72px)/5);gap:18px;overflow-x:auto;scroll-snap-type:x proximity;padding-bottom:12px;scrollbar-width:thin}.qq-discovery .qq-card{min-width:0;display:flex;flex-direction:column;padding:0;scroll-snap-align:start}.qq-card-img-wrap{display:block;width:100%;aspect-ratio:1.29;position:relative;border-radius:7px;overflow:hidden;background:var(--hover-bg)}.qq-card-img-wrap:before,.qq-chart-image:before,.qq-digital-cover:before{content:'♪';position:absolute;inset:0;display:grid;place-items:center;font-size:28px;color:var(--text-secondary);opacity:.25}.qq-card-img-wrap img,.qq-chart-image img,.qq-digital-cover img{position:relative;width:100%;height:100%;object-fit:cover;display:block;transition:transform .3s}.qq-card:hover img{transform:scale(1.045)}.qq-card-name{font-size:13px;line-height:1.6;font-weight:600;margin-top:10px;width:100%;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.qq-card-meta{font-size:11px;color:var(--text-secondary);margin-top:4px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qq-card:hover .qq-chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px 22px}.qq-discovery .qq-chart-card{display:flex;align-items:center;gap:13px;padding:12px 0;border-bottom:1px solid var(--border-color);min-width:0}.qq-chart-card:hover .qq-chart-copy strong{color:var(--primary-color)}.qq-chart-number{font-size:20px;letter-spacing:-1px;font-variant-numeric:tabular-nums;width:27px;color:var(--text-secondary);opacity:.5}.qq-chart-image{position:relative;width:52px;height:52px;border-radius:9px;overflow:hidden;background:var(--hover-bg);flex-shrink:0}.qq-chart-copy{display:flex;flex-direction:column;gap:6px;flex:1;min-width:0}.qq-chart-copy strong{font-size:13px;font-weight:600}.qq-chart-copy>span{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-secondary)}.qq-chart-card>svg{color:var(--text-secondary);flex-shrink:0}.qq-album-card .qq-card-img-wrap{border-radius:3px 10px 10px 3px;border-left:3px solid #8b8b8b55;box-sizing:border-box}.qq-section-disc{color:var(--text-secondary);opacity:.5}.qq-digital-section{padding:25px;border-radius:18px;background:var(--bg-sidebar);border:1px solid var(--border-color)}.qq-digital-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px 24px}.qq-discovery .qq-digital-card{display:flex;align-items:center;gap:13px;padding:0;min-width:0}.qq-digital-cover{width:65px;height:65px;border-radius:6px;overflow:hidden;position:relative;flex-shrink:0;background:var(--hover-bg)}.qq-digital-card>span:nth-child(2){min-width:0;flex:1}.qq-digital-card strong,.qq-digital-card small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qq-digital-card strong{font-size:13px;font-weight:600}.qq-digital-card small{font-size:11px;color:var(--text-secondary);margin-top:7px}.qq-digital-card>svg{flex-shrink:0;color:var(--text-secondary)}.qq-ticket-list{display:grid;grid-template-columns:1fr 1fr;gap:12px}.qq-ticket-item{padding:16px;border:1px solid var(--border-color);border-radius:12px;display:flex;flex-direction:column;gap:8px}.qq-ticket-item strong{font-size:13px}.qq-ticket-item span{font-size:11px;color:var(--text-secondary)}.qq-section-error{padding:13px;margin-bottom:18px;border:1px solid var(--border-color);border-radius:10px;font-size:12px;line-height:1.8;color:var(--text-secondary)}.qq-section-error button{color:var(--primary-color);margin-left:12px}.qq-empty{text-align:center;padding:60px;color:var(--text-secondary)}.qq-empty button{color:var(--primary-color);font-size:13px}@container(max-width:700px){.qq-album-shelf{grid-auto-columns:calc((100% - 36px)/3)}.qq-chart-grid{grid-template-columns:1fr 1fr;gap:0 12px}.qq-chart-number{display:none}.qq-digital-section{padding:18px}.qq-digital-cover{width:48px;height:48px}}@container(max-width:480px){.qq-chart-grid,.qq-digital-grid,.qq-ticket-list{grid-template-columns:1fr}.qq-section-heading h2{font-size:18px}.qq-section-caption{display:none}.qq-quick-nav button{padding:9px 12px}.qq-quick-nav svg:last-child{display:none}}@media(max-width:700px){.qq-discovery{padding:20px 18px}}@media(prefers-reduced-motion:reduce){.qq-discovery *{animation:none!important;transition:none!important}}
.qq-radio-shelf {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: clamp(130px, 19cqw, 215px);
    gap: 14px;
    overflow-x: auto;
    padding: 4px 2px 10px;
    scroll-snap-type: x proximity;
}
.qq-radio-card { display: grid; align-content: start; gap: 6px; min-width: 0; padding: 0; scroll-snap-align: start; }
.qq-radio-cover { position: relative; display: block; aspect-ratio: 1.29; overflow: hidden; border-radius: 9px; background: var(--discovery-raised); }
.qq-radio-cover img { width: 100%; height: 100%; object-fit: cover; transition: transform .35s var(--motion-ease); }
.qq-radio-card:not(:disabled):hover img { transform: scale(1.06); }
.qq-radio-play { position: absolute; right: 8px; bottom: 8px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: #17171ac9; color: #fff; }
.qq-radio-card strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.qq-radio-card small { color: var(--discovery-muted); font-size: 11px; }
</style>
