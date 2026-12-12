<script setup>
import { computed } from 'vue'
import { ChevronRight, LoaderCircle, Music2, Play } from 'lucide-vue-next'

const props = defineProps({
    playlists: { type: Array, required: true },
    title: { type: String, default: '推荐歌单' },
    pendingPlaylist: { type: [String, Number], default: null },
    canBrowse: Boolean
})
const emit = defineEmits(['open', 'play', 'browse'])
const rankedPlaylists = computed(() => props.playlists
    .map((playlist, index) => ({ playlist, index, popularity: Number(playlist.playCount || playlist.playcount || 0) }))
    .sort((a, b) => b.popularity - a.popularity || a.index - b.index)
    .slice(0, 10)
    .map(item => item.playlist))
const coverUrl = item => item.coverImgUrl || item.picUrl
function metadata(item) {
    const name = item.creator?.nickname || item.creator?.name || (typeof item.creator === 'string' && item.creator)
    if (name) return name
    if (item.songCount) return item.songCount + ' 首'
    return ''
}
function playCount(item) {
    const count = Number(item.playCount || item.playcount || 0)
    if (!Number.isFinite(count) || count <= 0) return ''
    if (count >= 100000000) return `${(count / 100000000).toFixed(1).replace(/\.0$/, '')} 亿次播放`
    if (count >= 10000) return `${(count / 10000).toFixed(1).replace(/\.0$/, '')} 万次播放`
    return `${count.toLocaleString('zh-CN')} 次播放`
}
</script>

<template>
    <section v-if="rankedPlaylists.length" class="discovery-shelf">
        <header class="discovery-section-heading">
            <h2>{{ title }}</h2>
            <button v-if="canBrowse" type="button" @click="emit('browse')">查看全部 <ChevronRight :size="15" /></button>
        </header>
        <div class="discovery-playlists">
            <article v-for="item in rankedPlaylists" :key="item.id" class="discovery-playlist">
                <button type="button" class="discovery-playlist-open" @click="emit('open', item)">
                    <span class="discovery-playlist-art">
                        <Music2 :size="26" aria-hidden="true" />
                        <img v-if="coverUrl(item)" :key="coverUrl(item)" :src="coverUrl(item)" alt=""
                            loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="$event.target.hidden = true" />
                        <small v-if="playCount(item)" class="discovery-play-count"><Play :size="11" fill="currentColor" />{{ playCount(item) }}</small>
                    </span>
                    <strong :title="item.name">{{ item.name }}</strong>
                    <small v-if="metadata(item)">{{ metadata(item) }}</small>
                </button>
                <span class="discovery-play-anchor">
                    <button type="button" class="discovery-playlist-play" :disabled="pendingPlaylist === item.id"
                        :aria-label="'播放' + item.name" :title="'播放' + item.name" @click="emit('play', item)">
                        <LoaderCircle v-if="pendingPlaylist === item.id" class="discovery-spinning" :size="18" />
                        <Play v-else :size="17" fill="currentColor" />
                    </button>
                </span>
            </article>
        </div>
    </section>
</template>

<style scoped>
.discovery-shelf { margin-bottom: 28px; }
.discovery-playlists { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 20px 16px; }
.discovery-playlist { position: relative; min-width: 0; animation: discovery-rise .5s var(--motion-ease) both; }
.discovery-playlist:nth-child(5n + 2) { animation-delay: .035s; }
.discovery-playlist:nth-child(5n + 3) { animation-delay: .07s; }
.discovery-playlist:nth-child(5n + 4) { animation-delay: .105s; }
.discovery-playlist:nth-child(5n + 5) { animation-delay: .14s; }
.discovery-playlist-open, .discovery-playlist-play { padding: 0; border: 0; cursor: pointer; font: inherit; }
.discovery-playlist .discovery-playlist-open { display: block; width: 100%; background: none; color: var(--discovery-text); text-align: left; border-radius: 7px; }
.discovery-playlist-art { display: grid; place-items: center; isolation: isolate; position: relative; aspect-ratio: 1.29; background: var(--discovery-raised); border-radius: 7px; overflow: hidden; }
.discovery-playlist-art .discovery-play-count { position: absolute; z-index: 2; top: 8px; right: 8px; display: inline-flex; align-items: center; gap: 5px; max-width: calc(100% - 16px); padding: 5px 8px; overflow: hidden; border: 1px solid #ffffff25; border-radius: 999px; background: #1119; color: #fff; font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; backdrop-filter: blur(12px); }
.discovery-playlist-art > svg { color: var(--discovery-muted); opacity: .4; }
.discovery-playlist-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .57s var(--motion-ease); }
.discovery-playlist:is(:hover,:focus-within) img { transform: scale(1.066); }
.discovery-playlist strong, .discovery-playlist small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.discovery-playlist strong { margin-top: 8px; font-size: 13px; font-weight: 650; }
.discovery-playlist small { margin-top: 3px; font-size: 11px; color: var(--discovery-muted); }
.discovery-play-anchor { position: absolute; inset: 0 0 auto; aspect-ratio: 1.29; pointer-events: none; }
.discovery-playlist .discovery-playlist-play {
    position: absolute; right: 9px; bottom: 9px; display: grid; place-items: center; pointer-events: auto;
    width: 38px; height: 38px; border-radius: 50%; background: #f7f5f3; color: #1c1b1e;
    opacity: 0; transform: translateY(7px) scale(.9); transition: opacity .24s, transform .29s var(--motion-ease), background-color .2s;
}
.discovery-playlist-play svg:not(.discovery-spinning) { margin-left: 1px; }
.discovery-playlist:is(:hover,:focus-within) .discovery-playlist-play, .discovery-playlist .discovery-playlist-play:disabled { opacity: 1; transform: none; }
.discovery-playlist .discovery-playlist-play:hover { background: #fff; transform: scale(1.06); }
.discovery-playlist .discovery-playlist-play:active { transform: scale(.93); }
.discovery-playlist .discovery-playlist-play:disabled { cursor: wait; }
@media (hover: none) { .discovery-playlist .discovery-playlist-play { opacity: 1; transform: none; } }
@container (max-width: 650px) { .discovery-playlists { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 15px 12px; } }
@container (max-width: 440px) { .discovery-playlists { grid-template-columns: repeat(2,minmax(0,1fr)); } }
</style>
