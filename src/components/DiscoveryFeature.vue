<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowRight, ChevronLeft, ChevronRight, LoaderCircle, Play } from 'lucide-vue-next'

const props = defineProps({
    playlists: { type: Array, default: () => [] },
    source: { type: String, required: true },
    pendingPlaylist: { type: [String, Number], default: null }
})
const emit = defineEmits(['open', 'play-playlist'])
const rankedPlaylists = computed(() => props.playlists
    .map((playlist, index) => ({ playlist, index, popularity: Number(playlist.playCount || playlist.playcount || 0) }))
    .sort((a, b) => b.popularity - a.popularity || a.index - b.index)
    .map(item => item.playlist))
const slides = computed(() => rankedPlaylists.value.slice(0, 3).map(playlist => ({
    playlist,
    src: playlist.coverImgUrl || playlist.picUrl || '',
    title: playlist.name
})))
const selected = ref(0)
const active = computed(() => slides.value[selected.value])
const next = computed(() => slides.value[(selected.value + 1) % slides.value.length] || slides.value[0])
const title = computed(() => '精选推荐')
const starting = computed(() => props.pendingPlaylist === active.value?.playlist.id)
const requestedIndex = ref(null)
const readyImages = new Set()
let motionVersion = 0

watch(() => slides.value.length, length => {
    selected.value = Math.min(selected.value, Math.max(0, length - 1))
    requestedIndex.value = null
    motionVersion++
})

function select(index) {
    if (!slides.value.length) return
    const target = (index + slides.value.length) % slides.value.length
    const version = ++motionVersion
    requestedIndex.value = target
    const source = slides.value[target].src
    if (!source) {
        selected.value = target
        requestedIndex.value = null
        return
    }
    if (readyImages.has(source)) {
        selected.value = target
        requestedIndex.value = null
        return
    }
    const image = new Image()
    image.src = source
    image.decode().catch(() => {}).then(() => {
        if (version !== motionVersion) return
        readyImages.add(source)
        selected.value = target
        requestedIndex.value = null
    })
}

function step(direction) {
    select((requestedIndex.value ?? selected.value) + direction)
}

onBeforeUnmount(() => { motionVersion++ })
</script>

<template>
    <section class="discovery-feature" aria-label="精选推荐">
        <article v-if="active" class="feature-main" @keydown.left.stop.prevent="step(-1)" @keydown.right.stop.prevent="step(1)">
            <Transition name="feature-photo">
                <img v-if="active.src" :key="active.playlist.id + ':' + active.src" class="feature-image" :src="active.src" alt="" fetchpriority="high" referrerpolicy="no-referrer" />
            </Transition>
            <Transition name="feature-caption">
                <div :key="active.playlist.id" class="feature-copy">
                    <p class="feature-label">{{ title }}</p>
                    <h2 :title="active.playlist.name">{{ active.playlist.name }}</h2>
                    <p class="feature-source">{{ source }}<template v-if="active.playlist.creator"> · {{ typeof active.playlist.creator === 'string' ? active.playlist.creator : active.playlist.creator.nickname || active.playlist.creator.name }}</template></p>
                    <div class="feature-actions">
                        <button type="button" class="feature-primary" :disabled="starting" @click="emit('play-playlist', active.playlist)">
                            <LoaderCircle v-if="starting" class="discovery-spinning" :size="15" />
                            <Play v-else :size="14" fill="currentColor" />
                            {{ starting ? '正在加载' : '播放歌单' }}
                        </button>
                        <button type="button" class="feature-secondary" @click="emit('open', active.playlist)">查看歌单 <ArrowRight :size="14" /></button>
                    </div>
                </div>
            </Transition>
            <div v-if="slides.length > 1" class="feature-controls">
                <div class="feature-dots" role="group" aria-label="切换精选推荐">
                    <button v-for="(slide, index) in slides" :key="slide.playlist.id" type="button" :aria-label="slide.playlist.name" :aria-pressed="selected === index" @click="select(index)" />
                </div>
                <button class="feature-arrow" type="button" aria-label="上一张推荐" @click="step(-1)"><ChevronLeft :size="15" /></button>
                <button class="feature-arrow" type="button" aria-label="下一张推荐" @click="step(1)"><ChevronRight :size="15" /></button>
            </div>
        </article>
        <button v-if="active && next && slides.length > 1" type="button" class="feature-next" :aria-label="'切换到' + next.playlist.name" @click="step(1)">
            <Transition v-if="next.src" name="feature-photo">
                <img :key="next.playlist.id + ':' + next.src" class="feature-image" :src="next.src" alt="" referrerpolicy="no-referrer" />
            </Transition>
            <Transition name="feature-caption">
                <span :key="next.playlist.id" class="feature-next-copy" :title="next.playlist.name">
                    <small>下一张推荐</small><strong>{{ next.playlist.name }}</strong>
                </span>
            </Transition>
            <span class="feature-next-arrow"><ArrowRight :size="17" /></span>
        </button>
    </section>
</template>

<style scoped>
.discovery-feature { display: grid; grid-template-columns: minmax(0,2.08fr) minmax(0,1fr); gap: 14px; margin-bottom: 26px; }
.feature-main, .feature-next {
    position: relative; isolation: isolate; overflow: clip; min-height: clamp(272px,23vw,386px);
    border-radius: 11px; background: #232329; color: #fff; text-align: left;
}
.feature-next { border: 0; cursor: pointer; }
.feature-main::after, .feature-next::after {
    content: ''; position: absolute; inset: 0; pointer-events: none; z-index: -1;
    background: linear-gradient(0deg,#09080bef 0%,#09080b65 41%,transparent 83%),
        linear-gradient(90deg,#0a0a0c65,transparent 91%);
}
.feature-next::after { background: linear-gradient(0deg,#100d0bed,#100d0b42 54%,transparent 87%); }
.feature-image { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-fit: cover; transform: scale(1); transition: transform .62s var(--motion-ease); }
.feature-next:hover .feature-image { transform: scale(1.045); }
.feature-copy { position: absolute; inset: auto 0 0; padding: 0 clamp(22px,3.1vw,48px) 40px; pointer-events: none; }
.feature-label { display: inline-flex; align-items: center; gap: 8px; color: #f2e9ec; font-size: 11px; font-weight: 650; letter-spacing: .12em; }
.feature-label::before { content: ''; width: 13px; height: 2px; background: #ff8290; }
.feature-copy h2 {
    margin: 8px 0 0; max-width: 13em; font-size: clamp(28px,3.8vw,59px); font-weight: 720;
    line-height: 1.16; letter-spacing: -.043em; text-shadow: 0 3px 23px #0008;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.feature-source { color: #e0dbe1; margin-top: 7px; font-size: 12px; }
.feature-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.feature-primary, .feature-secondary {
    display: inline-flex; align-items: center; gap: 8px; pointer-events: auto; border: 0; min-height: 37px;
    padding: 0 13px; border-radius: 6px; color: #171719; background: #f8f6f4; font-family: inherit; font-size: 12px; font-weight: 700;
    cursor: pointer; transition: transform .2s var(--motion-ease), background-color .2s;
}
.feature-primary:hover { background: #fff; transform: translateY(-2px); }
.feature-primary:disabled { opacity: .82; cursor: wait; transform: none; }
.feature-primary:active, .feature-secondary:active { transform: scale(.96); }
.feature-secondary { border: 1px solid #ffffff54; background: #17151963; color: #fff; }
.feature-secondary:hover { background: #ffffff25; }
.feature-controls { position: absolute; right: 13px; bottom: 13px; display: flex; gap: 4px; align-items: center; }
.feature-dots { display: flex; margin-right: 4px; }
.feature-dots button {
    display: grid; place-items: center; width: 15px; height: 28px; border: 0;
    border-radius: 6px; background: none; cursor: pointer; transition: width .26s var(--motion-ease);
}
.feature-dots button::after { content: ''; width: 5px; height: 5px; border-radius: 9px; background: #ffffff93; transition: width .26s var(--motion-ease), background-color .2s; }
.feature-dots button[aria-pressed="true"] { width: 22px; }
.feature-dots button[aria-pressed="true"]::after { width: 16px; background: #fff; }
.feature-arrow, .feature-next-arrow {
    display: grid; place-items: center; width: 28px; height: 28px;
    border: 1px solid #fff5; border-radius: 50%; color: #fff; background: #16141783;
    transition: background-color .2s, transform .23s var(--motion-ease);
}
.feature-arrow { cursor: pointer; }
.feature-arrow:hover, .feature-next:hover .feature-next-arrow { background: #ffffff30; }
.feature-next:hover .feature-next-arrow { transform: translateX(2px); }
.feature-next-arrow { position: absolute; bottom: 20px; right: 15px; width: 32px; height: 32px; }
.feature-next-copy { position: absolute; inset: auto 56px 21px 18px; display: grid; gap: 4px; }
.feature-next-copy small { color: #e4dbd5; font-size: 11px; }
.feature-next-copy strong {
    font: 700 clamp(15px,1.7vw,24px)/1.24 var(--editorial-font); letter-spacing: -.025em;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.feature-photo-enter-active { transition: opacity .55s var(--motion-ease), transform .72s var(--motion-ease); }
.feature-photo-enter-from { opacity: 0; transform: scale(1.036); }
.feature-photo-leave-active { transition: opacity .56s linear; z-index: -3; }
.feature-photo-leave-to { opacity: .42; }
.feature-caption-enter-active { transition: opacity .4s .07s var(--motion-ease), transform .54s var(--motion-ease); }
.feature-caption-leave-active { transition: opacity .17s ease, transform .19s ease; pointer-events: none; }
.feature-caption-leave-active :is(.feature-primary, .feature-secondary) { pointer-events: none; }
.feature-caption-enter-from { opacity: 0; transform: translateY(13px); }
.feature-caption-leave-to { opacity: 0; transform: translateY(-5px); }
@container (max-width: 650px) {
    .discovery-feature { grid-template-columns: minmax(0,1.8fr) minmax(0,1fr); gap: 10px; }
    .feature-main, .feature-next { min-height: 243px; }
    .feature-copy { padding-inline: 20px; }
    .feature-next-copy { left: 12px; right: 42px; }
    .feature-next-arrow { right: 8px; width: 26px; height: 26px; }
}
@container (max-width: 440px) {
    .discovery-feature { grid-template-columns: minmax(0,1fr); }
    .feature-next { display: none; }
}
</style>
