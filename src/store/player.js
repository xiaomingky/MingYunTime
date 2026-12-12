import { defineStore } from 'pinia'
import { normalizeLocalFileUrl } from '../utils/local-file-url'
import { qishuiInvoke } from '../api/qishui'
import { lyricIndexAt } from '../utils/lyric-timing'
import { neteasePlaybackLevels, neteaseStreamInfo, kugouStreamInfo } from '../utils/playback-quality'
import { resolveKugouPlayback } from '../utils/kugou-playback'
import { QISHUI_QUALITY_LABELS, qishuiQualityLabel } from '../utils/qishui-quality'
import request, { getSongUrl, getLyric, getNewLyric, cloudSearch } from '../api'
import { qqSongPlay, qqLyric, qqDownload, qqSongInfo, qqBatchSongInfo, normalizeQQSong } from '../api/qq'
import {
    kugouSongUrl, kugouSongUrlNew, kugouSongDetail, normalizeKugouSong,
    kugouVideoUrl, kugouSongMv, kugouVideoDetail, kugouSearch, kugouNativeBridge, kugouDirect
} from '../api/kugou'
import { useMessageStore } from './message'
import { useSettingsStore } from './settings'
import { getCurrentPlatform } from '../api'

// 网易云音质 level -> 中文名 映射（已实测：jymaster/sky/dolby 均映射成 jyeffect，故移除）
const NETEASE_QUALITY_LABELS = {
    standard: '标准',
    higher: '较高',
    exhigh: '极高',
    lossless: '无损',
    hires: 'Hi-Res',
    jyeffect: '高清环绕声'
}
// QQ 音质偏好，实际档位从获授权的音频文件名确认
const QQ_QUALITY_LABELS = {
    '128': '标准',
    '320': '高品',
    m4a: '标准 AAC',
    flac: '无损'
}
// QQ 音质回退链：所选音质无资源时按序尝试
const QQ_QUALITY_FALLBACK = {
    flac: ['flac', '320', '128'],
    '320': ['320', '128'],
    m4a: ['m4a', '128'],
    '128': ['128', '320']
}
// 酷狗音质偏好；是否授权及实际格式由当前官方响应确认
const KUGOU_QUALITY_LABELS = {
    '128': '标准',
    '320': '高品',
    flac: '无损',
    high: 'Hi-Res',
    viper_atmos: '蝰蛇全景声',
    viper_clear: '蝰蛇清澈',
    super: '超品'
}
// 酷狗音质回退链：所选音质无资源时按序尝试
const KUGOU_QUALITY_FALLBACK = {
    flac: ['flac', '320', '128'],
    high: ['high', 'flac', '320', '128'],
    viper_atmos: ['viper_atmos', 'flac', '320', '128'],
    viper_clear: ['viper_clear', 'flac', '320', '128'],
    super: ['super', 'flac', '320', '128'],
    '320': ['320', '128'],
    '128': ['128', '320']
}

// 音效广场（Web Audio 等效实现）：参数来自本地 ViPER 预设的听感复刻
const SOUND_EFFECTS = {
    'none': { label: '关闭', makeup: 1, stages: [] },
    'vocal': {
        label: '纯净人声', makeup: 2.0,
        stages: [
            { type: 'highpass', freq: 110 },
            { type: 'peak', freq: 300, gain: -5, q: 1.0 },
            { type: 'peak', freq: 2800, gain: 6, q: 1.2 },
            { type: 'peak', freq: 7500, gain: 3, q: 0.8 }
        ]
    },
    'bass': {
        label: '超重低音', makeup: 1.8,
        stages: [
            { type: 'lowshelf', freq: 80, gain: 12 },
            { type: 'peak', freq: 160, gain: 5, q: 0.8 },
            { type: 'highshelf', freq: 6000, gain: -3 },
            { type: 'compress', threshold: -18, ratio: 4 }
        ]
    },
    '3d': {
        label: '3D丽音', makeup: 2.0,
        stages: [
            { type: 'widen', delay: 0.012, amount: 0.45 },
            { type: 'highshelf', freq: 6000, gain: 2 }
        ]
    },
    'rotate': {
        label: '3D旋转', makeup: 2.0,
        stages: [{ type: 'rotate', rate: 0.3, depth: 0.95 }]
    },
    'concert': {
        label: '演唱会', makeup: 2.8,
        stages: [
            { type: 'reverb', seconds: 1.6, decay: 2.6, level: 0.8 },
            { type: 'highshelf', freq: 5000, gain: 3 }
        ]
    },
    'dolbyCrystal': {
        label: '杜比水晶', makeup: 2.6,
        stages: [
            { type: 'eq10', gains: [2.4, 3.3, 3.3, 2.4, 0.4, 2.2, 2.9, 3.9, 3.6, 1.5] },
            { type: 'widen', delay: 0.012, amount: 0.4 },
            { type: 'reverb', seconds: 0.9, decay: 3.2, level: 0.45 },
            { type: 'lowshelf', freq: 100, gain: 5 },
            { type: 'peak', freq: 3500, gain: 5, q: 1.2 }
        ]
    },
    'dolbyPro': {
        label: '杜比逻辑', makeup: 3.0,
        stages: [
            { type: 'eq10', gains: [5.6, 4.8, 2.8, 0, 0, 0, 0, -0.5, 2.8, 4] },
            { type: 'widen', delay: 0.018, amount: 0.55 },
            { type: 'reverb', seconds: 1.2, decay: 2.8, level: 0.6 },
            { type: 'lowshelf', freq: 78, gain: 8 },
            { type: 'peak', freq: 3500, gain: 2, q: 1.2 }
        ]
    },
    'surround': {
        label: '高保真环绕', makeup: 2.4,
        stages: [
            { type: 'eq10', gains: [3, 2, 1, 0, 0, 1, 2, 3, 3, 2] },
            { type: 'widen', delay: 0.015, amount: 0.5 },
            { type: 'reverb', seconds: 1.1, decay: 2.8, level: 0.5 }
        ]
    },
    'cinematic': {
        label: '影院', makeup: 2.8,
        stages: [
            { type: 'eq10', gains: [4, 3, 2, 1, 0, 1, 2, 3, 4, 3] },
            { type: 'reverb', seconds: 1.8, decay: 2.4, level: 0.75 },
            { type: 'widen', delay: 0.016, amount: 0.6 }
        ]
    },
    'live': {
        label: '现场演唱会', makeup: 2.7,
        stages: [
            { type: 'eq10', gains: [2, 2, 1, 0, 0, 1, 2, 3, 3, 2] },
            { type: 'reverb', seconds: 2.2, decay: 2.2, level: 0.8 },
            { type: 'highshelf', freq: 5000, gain: 2 }
        ]
    },
    'livehouse': {
        label: 'LiveHouse', makeup: 2.6,
        stages: [
            { type: 'eq10', gains: [3, 2, 1, 0, 0, 1, 2, 3, 4, 3] },
            { type: 'reverb', seconds: 1.3, decay: 2.6, level: 0.7 },
            { type: 'widen', delay: 0.01, amount: 0.4 }
        ]
    },
    'valhalla': {
        label: '大厅混响', makeup: 3.0,
        stages: [
            { type: 'reverb', seconds: 2.8, decay: 2.0, level: 0.9 },
            { type: 'highshelf', freq: 6000, gain: 2 }
        ]
    },
    'lively': {
        label: '节奏增强', makeup: 2.0,
        stages: [
            { type: 'eq10', gains: [4, 3, 2, 1, 0, -1, 0, 2, 3, 3] },
            { type: 'widen', delay: 0.008, amount: 0.35 },
            { type: 'lowshelf', freq: 90, gain: 6 }
        ]
    }
}

const makeQueueItemId = () => `queue-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
const readStoredJson = (key, fallback) => {
    try {
        if (typeof localStorage === 'undefined') return fallback
        const value = JSON.parse(localStorage.getItem(key) || 'null')
        return value == null ? fallback : value
    } catch (e) {
        return fallback
    }
}
const storedPlaylist = readStoredJson('playlist', [])
const storedCurrentSong = readStoredJson('current_song', null)
const storedCurrentIndex = Number.parseInt(typeof localStorage !== 'undefined' ? localStorage.getItem('current_index') : '', 10)
const storedPlayMode = Number.parseInt(typeof localStorage !== 'undefined' ? localStorage.getItem('play_mode') : '', 10)
const initialPlaylist = Array.isArray(storedPlaylist)
    ? storedPlaylist.map(song => ({ ...song, queueItemId: song.queueItemId || makeQueueItemId() }))
    : []
const isQQPlatform = () => getCurrentPlatform() === 'qq'
const isKugouPlatform = () => getCurrentPlatform() === 'kugou'
const qualityLabel = (lv, platform = getCurrentPlatform()) => {
    if (!lv || lv === 'unknown') return '平台未标注'
    if (platform === 'qishui') return qishuiQualityLabel(lv)
    if (platform === 'qq') return QQ_QUALITY_LABELS[lv] || lv
    if (platform === 'kugou') return KUGOU_QUALITY_LABELS[lv] || lv
    return NETEASE_QUALITY_LABELS[lv] || lv
}
// 按平台读取对应的 localStorage 音质（网易云 music_quality / QQ qq_music_quality / 酷狗 kugou_music_quality）
const readInitialQuality = () => {
    if (getCurrentPlatform() === 'qishui') return localStorage.getItem('qishui_music_quality') in QISHUI_QUALITY_LABELS ? localStorage.getItem('qishui_music_quality') : 'auto'
    if (isQQPlatform()) {
        const val = localStorage.getItem('qq_music_quality')
        return val && QQ_QUALITY_LABELS[val] ? val : '128'
    }
    if (isKugouPlatform()) {
        const val = localStorage.getItem('kugou_music_quality')
        return val && KUGOU_QUALITY_LABELS[val] ? val : '128'
    }
    // 网易云：校验值是否仍在有效列表中（清理已移除的 sky/jymaster/dolby 等旧值）
    const val = localStorage.getItem('music_quality')
    return val && NETEASE_QUALITY_LABELS[val] ? val : 'standard'
}

export const usePlayerStore = defineStore('player', {
    state: () => ({
        currentSong: storedCurrentSong && storedCurrentSong.id ? storedCurrentSong : {
            id: null,
            name: '歌曲名',
            artist: '歌手',
            al: {
                name: '专辑',
                picUrl: ''
            },
            duration: 0,
        },
        isPlaying: false,
        currentTime: 0,
        volume: 50,
        playlist: initialPlaylist,
        currentIndex: Number.isFinite(storedCurrentIndex) && storedCurrentIndex >= 0 && storedCurrentIndex < initialPlaylist.length
            ? storedCurrentIndex : -1,
        playMode: [0, 1, 2].includes(storedPlayMode) ? storedPlayMode : 0, // 0: list loop, 1: single loop, 2: random
        shuffleBag: [],
        shuffleHistory: [],
        audio: null,
        playbackLoading: false,
        _playRequestId: 0,
        showSongDetail: false,
        showPlaylist: false,
        lyrics: [],
        yrcLyrics: null, // 逐词歌词数据: [{ time, duration, words: [{ startTime, duration, text }], ttext }]
        lyricSource: '', // 当前歌词来源：'qq' | 'kugou' | 'netease' | 'local' | ''
        lyricDisplayMode: localStorage.getItem('lyric_display_mode') || 'word', // 'word' 逐词 | 'line' 逐行
        ctx: null,
        analyser: null,
        source: null,
        dataArray: null,
        timeDataArray: null,
        isLiked: false,
        showMvPlayer: false,
        currentMvId: null,
        currentMvUrl: '',
        currentMvTitle: '', // MV 实际标题（解决播放时显示歌曲名的问题）
        currentMvAudioUrl: '', // DASH 音视频分离时的音频地址（下载时合并用）
        currentMvPlayType: '', // 播放类型提示：m3u8/flv/live/direct，优先于 URL 后缀判断
        currentMvDanmakuCid: null, // B站流的 cid（网址解析播放时按 cid 拉取弹幕；其他来源为 null）
        currentMvLocalMode: false,
        currentMvEpisodes: [],
        currentMvEpisode: null,
        mvSearchCandidates: [], // 网易云 MV 搜索结果（供 UI 选择）
        showMvSearchPicker: false, // 是否显示 MV 选择弹层
        // 启动时默认不自动开启桌面歌词（即使上次开启过），需用户手动点击开关
        showDesktopLyrics: false,
        desktopLyricFont: localStorage.getItem('desktop_lyric_font') || '',
        desktopLyricColor: localStorage.getItem('desktop_lyric_color') || '#00E5FF',
        // 桌面歌词模式：'complex' 复杂模式（封面+控制+歌词）/ 'simple' 简约模式（仅歌词）
        desktopLyricMode: localStorage.getItem('desktop_lyric_mode') || 'complex',
        // 桌面歌词背景透明度 0-100（百分比，100=不透明）
        desktopLyricOpacity: parseInt(localStorage.getItem('desktop_lyric_opacity') || '100', 10),
        bgMode: localStorage.getItem('player_bg_mode') || 'cover', // 'cover' | 'classic'
        audioDevices: [],
        currentDeviceId: localStorage.getItem('audio_device_id') || '',
        recentSongs: JSON.parse(localStorage.getItem('recent_songs') || '[]'),
        localSongs: JSON.parse(localStorage.getItem('local_songs') || '[]'),
        quality: readInitialQuality(),
        // 沉浸环绕声(level=sky)的子类型：'c51'(5.1环绕,默认) / 'aac'
        immerseType: localStorage.getItem('music_immerse_type') || 'c51',
        playbackRate: parseFloat(localStorage.getItem('playback_rate') || '1'),
        autoFetchLyric: localStorage.getItem('auto_fetch_lyric') !== 'false',
        eqEnabled: localStorage.getItem('eq_enabled') === 'true',
        eqPreset: 'default',
        eqBands: [
            { freq: 32, gain: 0 },
            { freq: 64, gain: 0 },
            { freq: 125, gain: 0 },
            { freq: 250, gain: 0 },
            { freq: 500, gain: 0 },
            { freq: 1000, gain: 0 },
            { freq: 2000, gain: 0 },
            { freq: 4000, gain: 0 },
            { freq: 8000, gain: 0 },
            { freq: 16000, gain: 0 }
        ],
        eqFilters: [],
        eqDryGain: null,
        eqWetGain: null,
        soundEffect: localStorage.getItem('sound_effect') || 'none',
        fxInput: null,
        fxDryGain: null,
        fxWetGain: null,
        fxMakeup: null,
        fxLimiter: null,
        fxNodes: [],
        fxFirstNode: null,
        fxLfo: null,
        fxIrCache: {},
        eqPresets: {
            'default': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            'pop': [3, 2, 1, 0, -1, -1, 0, 1, 2, 3],
            'classical': [2, 1, 0, 0, 1, 2, 1, 0, -1, -2],
            'rock': [4, 3, 1, -1, -2, -1, 0, 1, 2, 2],
            'electronic': [5, 4, 2, 0, -2, -1, 0, 2, 4, 5],
            'vocal': [-2, -1, 0, 2, 3, 3, 2, 1, 0, -1],
            'jazz': [2, 1, 0, 1, 2, 2, 1, 1, 0, -1],
            'bass': [6, 5, 3, 1, 0, 0, 0, 0, 0, 0]
        },
    }),
    actions: {
        _normalizeQueue(list, preserveQueueIds = true) {
            return (Array.isArray(list) ? list : []).filter(song => song && song.id).map(song => ({
                ...song,
                queueItemId: preserveQueueIds && song.queueItemId ? song.queueItemId : makeQueueItemId()
            }))
        },
        _resetShuffleState() {
            this.shuffleBag = []
            this.shuffleHistory = []
        },
        _getRandomNextIndex() {
            const candidates = this.playlist
                .map((song, index) => ({ song, index }))
                .filter(({ index }) => index !== this.currentIndex)
            if (!candidates.length) return this.currentIndex
            const candidateIndexes = candidates.map(item => item.index)
            const available = new Set(candidateIndexes)
            const bag = this.shuffleBag.filter(index => available.has(index))
            this.shuffleBag = bag.length ? bag : [...candidateIndexes]
            const pick = Math.floor(Math.random() * this.shuffleBag.length)
            const nextIndex = this.shuffleBag.splice(pick, 1)[0]
            // 记录当前项而不是下一项，这样随机模式下的“上一首”能回到真实播放历史。
            if (this.currentIndex >= 0) this.shuffleHistory.push(this.currentIndex)
            if (this.shuffleHistory.length > this.playlist.length * 2) this.shuffleHistory.shift()
            return nextIndex
        },
        restorePlaybackState() {
            if (!this.playlist.length) return
            if (this.currentIndex < 0 || this.currentIndex >= this.playlist.length) {
                this.currentIndex = 0
            }
            const queued = this.playlist[this.currentIndex], saved = this.currentSong
            const sameItem = saved?.id === queued.id && saved?.platform === queued.platform &&
                (!saved.queueItemId || saved.queueItemId === queued.queueItemId)
            // Queue metadata keeps provider units (Kugou milliseconds), whereas
            // the active player stores seconds after the audio is resolved.
            this.currentSong = sameItem ? {...queued,...saved,queueItemId:queued.queueItemId} : {
                ...queued, duration:queued.dt ? queued.dt/1000 : queued.platform === 'kugou' ? (queued.duration || 0)/1000 : queued.duration || 0
            }
        },
        initAudio() {
            // Keep one media element and one Web Audio source for its lifetime.
            if (this.audio) return
            this.yrcLyrics = null // 重置逐词歌词
            this.lyricSource = '' // 重置歌词来源
            if (this.ctx) {
                try { this.ctx.close() } catch (e) {}
                this.ctx = null
                this.analyser = null
                this.dataArray = null
                this.timeDataArray = null
                this.source = null
                this.eqFilters = []
                this.eqDryGain = null
                this.eqWetGain = null
                this.volumeGain = null
            }

            this.audio = new Audio()
            this.audio.crossOrigin = "anonymous";
            // 系统媒体会话（SMTC）桥接：注册全局控制按钮（媒体键/任务栏媒体栏/系统浮层共用），幂等
            this._initMediaSessionHandlers()
            this.audio.ontimeupdate = () => {
                // 节流 currentTime 更新：ontimeupdate 每秒触发 4-15 次，
                // 但 currentTime 是响应式变量，每次更新会触发进度条、歌词高亮等多处 watch
                // 限制到每 200ms 更新一次（5fps），播放进度条和歌词高亮无感知差异
                const now = (typeof performance !== 'undefined' ? performance.now() : Date.now())
                if (this._lastTimeUpdate && now - this._lastTimeUpdate < 200) {
                    // 仍要检查无缝播放预加载（不依赖 UI 更新）
                    if (this.audio.duration && this.audio.currentTime > 0 && this.audio.duration - this.audio.currentTime < 1 && !this._nextPreloaded) {
                        this._nextPreloaded = true
                        this._preloadNextSong()
                    }
                    return
                }
                this._lastTimeUpdate = now
                this.currentTime = this.audio.currentTime
                // 同步进度给系统媒体会话（SMTC 进度条/歌词匹配依赖它）
                this._updateMediaSessionPositionState()
                // 无缝播放：在歌曲结束前1秒预加载下一首
                if (this.audio.duration && this.audio.currentTime > 0 && this.audio.duration - this.audio.currentTime < 1 && !this._nextPreloaded) {
                    this._nextPreloaded = true
                    this._preloadNextSong()
                }
                // 桌面歌词状态更新：直接调用（内部有 50ms 节流）
                // 不用 requestAnimationFrame，因为主窗口最小化后 RAF 会被暂停
                if (this.showDesktopLyrics) {
                    this.updateDesktopLyricsState()
                }
            }
            const replacementAudio = this.audio
            replacementAudio.onended = () => this._handleAudioEnded(replacementAudio)
            this.audio.onerror = (e) => {
                if (e.target !== this.audio) return
                console.error('Audio error:', e)
                this.isPlaying = false
            }
            this.audio.onloadedmetadata = () => {
                // QQ 歌曲: 始终用 audio.duration 覆盖(QQ API interval 字段单位不稳定,
                //   且流媒体实际时长才是播放器真正需要的)
                // 其他歌曲: 仅在 duration 为 0 时覆盖(避免覆盖已正确的元数据)
                if (this.currentSong?.platform === 'qq' || !this.currentSong.duration || this.currentSong.duration === 0) {
                    this.currentSong.duration = this.audio.duration
                }
                if (this.currentSong?.platform === 'qq' && this.currentSong.fullDuration > 0 && Number.isFinite(this.audio.duration)) {
                    this.currentSong.isPreview = this.audio.duration + 3 < this.currentSong.fullDuration
                }
                if (['netease','kugou'].includes(this.currentSong?.platform) && this.currentSong.fullDuration > 0 && Number.isFinite(this.audio.duration)) {
                    this.currentSong.isPreview = this.audio.duration + 3 < this.currentSong.fullDuration
                }
                this._updateMediaSessionPositionState()
            }
            // 播放状态变化直接挂 audio 事件：所有 play/pause 入口（UI/系统控制/MV 切换）都会经过这里，
            // 不用在每个 action 里单独同步
            this._bindPlaybackStateEvents(this.audio)
            this._applyVolume()
        },
        _bindPlaybackStateEvents(audio) {
            audio.addEventListener('play', () => {
                if (this.audio !== audio || audio.paused) return
                if (this._endingAudio === audio) this._endingAudio = null
                this.isPlaying = true
                this._setMediaSessionPlaybackState('playing')
            })
            audio.addEventListener('pause', () => {
                if (this.audio !== audio || !audio.paused) return
                this.isPlaying = false
                this._setMediaSessionPlaybackState('paused')
            })
        },
        _handleAudioEnded(audio) {
            if (this.audio !== audio || !audio?.ended || this.playbackLoading || this._endingAudio === audio) return false
            this._endingAudio = audio
            this._nextPreloaded = false
            this.next()
            return true
        },
        _hasAudioSource(audio = this.audio) {
            return !!audio?.getAttribute?.('src')
        },
        async _resumeAudioContexts() {
            for (const ctx of [this.ctx, this.boostCtx]) {
                if (ctx && ctx.state === 'suspended') await ctx.resume()
            }
        },
        async _applyAudioDevice() {
            // Once media is routed through Web Audio, the context owns its output.
            // Changing only HTMLAudioElement's sink does not move that output.
            const output = this.ctx?.setSinkId ? this.ctx : this.audio
            if (!output?.setSinkId) return
            const deviceId = this.currentDeviceId || ''
            try {
                await output.setSinkId(deviceId)
            } catch (error) {
                console.warn('Audio device unavailable; using the default output:', error.message)
                await output.setSinkId('')
                this.currentDeviceId = ''
                localStorage.removeItem('audio_device_id')
            }
        },
        async _startAudioPlayback(audio, requestId) {
            this._applyVolume()
            await this._resumeAudioContexts()
            if (this.audio !== audio || this._playRequestId !== requestId) return false
            audio.playbackRate = this.playbackRate
            let timer, onError
            const failed = new Promise((_, reject) => {
                onError = () => reject(new Error('音频无法解码或加载失败，请重新播放'))
                audio.addEventListener('error', onError, { once: true })
                timer = setTimeout(() => {
                    if (this.audio === audio && this._playRequestId === requestId) audio.pause()
                    reject(new Error('音频加载超时，请检查网络后重试'))
                }, 20000)
            })
            try { await Promise.race([audio.play(), failed]) }
            finally { clearTimeout(timer); audio.removeEventListener('error', onError) }
            if (this.audio !== audio || this._playRequestId !== requestId) return false
            this.isPlaying = !audio.paused
            return true
        },
        async rebuildAudioGraph() {
            if (!this.audio) return
            if (this.source && this.ctx) {
                this._applyVolume()
                return
            }

            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext
                if (!AudioCtx) return
                this.ctx = new AudioCtx()
                this.analyser = this.ctx.createAnalyser()
                this.analyser.fftSize = 256
                this.analyser.smoothingTimeConstant = 0.8
                this.dataArray = new Uint8Array(this.analyser.frequencyBinCount)
                this.timeDataArray = new Uint8Array(this.analyser.fftSize)

                this.source = this.ctx.createMediaElementSource(this.audio)

                // 创建 EQ 滤波器链（始终创建，通过干湿声 Gain 切换开关）
                this.createEqFilters()

                // 并联结构：
                // source -> dryGain -> analyser （直通，EQ 关闭时使用）
                // source -> eqFilters -> wetGain -> analyser （EQ 开启时使用）
                this.eqDryGain = this.ctx.createGain()
                this.eqWetGain = this.ctx.createGain()

                // 音效总线：EQ 干湿声都先进入 fxInput，音效对 EQ 开关无依赖
                this.fxInput = this.ctx.createGain()
                this.fxDryGain = this.ctx.createGain()
                this.fxWetGain = this.ctx.createGain()
                this.fxMakeup = this.ctx.createGain()
                this.fxLimiter = this.ctx.createDynamicsCompressor()
                this.fxLimiter.threshold.value = -3
                this.fxLimiter.ratio.value = 12
                this.fxLimiter.attack.value = 0.003
                this.fxLimiter.release.value = 0.1
                this.fxNodes = []
                this.fxFirstNode = null
                this.fxLfo = null

                this.source.connect(this.eqDryGain)
                this.eqDryGain.connect(this.fxInput)

                if (this.eqFilters.length) {
                    this.source.connect(this.eqFilters[0])
                    for (let i = 0; i < this.eqFilters.length - 1; i++) {
                        this.eqFilters[i].connect(this.eqFilters[i + 1])
                    }
                    this.eqFilters[this.eqFilters.length - 1].connect(this.eqWetGain)
                    this.eqWetGain.connect(this.fxInput)
                }

                this.fxInput.connect(this.fxDryGain)
                this.fxDryGain.connect(this.analyser)
                this.fxWetGain.connect(this.fxMakeup)
                this.fxMakeup.connect(this.fxLimiter)
                this.fxLimiter.connect(this.analyser)

                // 根据 eqEnabled 切换干湿声比例，避免反复 disconnect/connect 导致节点失效
                const now = this.ctx.currentTime
                this.eqDryGain.gain.setValueAtTime(this.eqEnabled ? 0 : 1, now)
                this.eqWetGain.gain.setValueAtTime(this.eqEnabled ? 1 : 0, now)

                // 音量增益节点:插入 analyser 与 destination 之间,支持超过 100% 音量放大(最大 500%)
                // audio.volume 固定为 1.0,实际音量由 volumeGain.gain 控制(volume/100)
                this.volumeGain = this.ctx.createGain()
                this.analyser.connect(this.volumeGain)
                this.volumeGain.connect(this.ctx.destination)
                this._applyVolume()
                this.applySoundEffect()
                await this._applyAudioDevice()
            } catch (e) {
                console.error('rebuildAudioGraph error:', e)
                // Once attached, a media source must remain connected to an output.
                if (this.source && this.ctx) {
                    try {
                        this.source.disconnect()
                        this.volumeGain = this.ctx.createGain()
                        this.source.connect(this.volumeGain)
                        this.volumeGain.connect(this.ctx.destination)
                        this._applyVolume()
                    } catch (fallbackError) {
                        console.error('Audio output fallback error:', fallbackError)
                    }
                } else {
                    try { await this.ctx?.close() } catch (closeError) {}
                    this.ctx = null
                    this.volumeGain = null
                    if (this.audio) this.audio.volume = Math.min(1, this.volume / 100)
                }
            }
        },
        // Retire legacy boost nodes only when replacing their media element.
        _tearDownBoostGraph() {
            if (this.boostSource) { try { this.boostSource.disconnect() } catch (e) {}; this.boostSource = null }
            if (this.boostGain) { try { this.boostGain.disconnect() } catch (e) {}; this.boostGain = null }
            if (this.boostCtx) { try { this.boostCtx.close() } catch (e) {}; this.boostCtx = null }
        },
        _ensureBoostGraph() {
            if (!this.audio || (this.volumeGain && this.ctx)) return
            this.rebuildAudioGraph().catch(error => console.error('Audio gain graph error:', error))
        },
        // EQ, visualization and boosted volume share the same media source.
        _applyVolume() {
            const gain = this.volume / 100
            if (this.audio && this.volumeGain && this.ctx) {
                this.audio.volume = 1.0
                this.volumeGain.gain.setValueAtTime(gain, this.ctx.currentTime)
                return
            }
            if (gain > 1) {
                this._ensureBoostGraph()
                if (this.volumeGain && this.ctx) {
                    this.audio.volume = 1.0
                    this.volumeGain.gain.setValueAtTime(gain, this.ctx.currentTime)
                    return
                }
            }
            // ctx 尚未建立/建图失败时,用原生 audio.volume(上限 1.0)
            if (this.audio) this.audio.volume = Math.min(1, gain)
        },
        async resetAudioElement() {
            const requestId = ++this._playRequestId
            const savedSrc = this.audio?.getAttribute('src') || ''
            const savedTime = this.audio?.currentTime ?? this.currentTime
            const savedVolume = this.volume
            const savedRate = Number(this.playbackRate) || this.audio?.playbackRate || 1
            const wasPlaying = this.isPlaying

            // audio 即将整体替换,先拆掉 boost 最小增益图(它绑定旧 audio 元素)
            if (this._tearDownBoostGraph) this._tearDownBoostGraph()
            if (this.audio) {
                try { this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load() } catch (e) {}
                this.audio = null
            }
            if (this.ctx) {
                try { this.ctx.close() } catch (e) {}
                this.ctx = null
                this.analyser = null
                this.dataArray = null
                this.timeDataArray = null
                this.source = null
                this.eqFilters = []
                this.eqDryGain = null
                this.eqWetGain = null
                this.volumeGain = null
            }

            this.audio = new Audio()
            this.audio.crossOrigin = "anonymous";
            this.audio.ontimeupdate = () => {
                this.currentTime = this.audio.currentTime
                // 同步进度给系统媒体会话（SMTC 进度条/歌词匹配依赖它）
                this._updateMediaSessionPositionState()
                // 无缝播放：提前1秒预加载
                if (this.audio.duration && this.audio.currentTime > 0 && this.audio.duration - this.audio.currentTime < 1 && !this._nextPreloaded) {
                    this._nextPreloaded = true
                    this._preloadNextSong()
                }
                if (this.showDesktopLyrics) {
                    this.updateDesktopLyricsState()
                }
            }
            const replacementAudio = this.audio
            replacementAudio.onended = () => this._handleAudioEnded(replacementAudio)
            this.audio.onerror = (e) => {
                if (e.target !== this.audio) return
                console.error('Audio error:', e)
                this.isPlaying = false
            }
            this.audio.onloadedmetadata = () => {
                // QQ 歌曲: 始终用 audio.duration 覆盖(QQ API interval 字段单位不稳定,
                //   且流媒体实际时长才是播放器真正需要的)
                // 其他歌曲: 仅在 duration 为 0 时覆盖(避免覆盖已正确的元数据)
                if (this.currentSong?.platform === 'qq' || !this.currentSong.duration || this.currentSong.duration === 0) {
                    this.currentSong.duration = this.audio.duration
                }
                if (this.currentSong?.platform === 'qq' && this.currentSong.fullDuration > 0 && Number.isFinite(this.audio.duration)) {
                    this.currentSong.isPreview = this.audio.duration + 3 < this.currentSong.fullDuration
                }
                if (['netease','kugou'].includes(this.currentSong?.platform) && this.currentSong.fullDuration > 0 && Number.isFinite(this.audio.duration)) {
                    this.currentSong.isPreview = this.audio.duration + 3 < this.currentSong.fullDuration
                }
                this._updateMediaSessionPositionState()
            }
            // 播放状态变化直接挂 audio 事件（与 initAudio 保持一致）
            this._bindPlaybackStateEvents(this.audio)
            this.audio.volume = Math.min(1, savedVolume / 100)

            if (savedSrc) this.audio.src = normalizeLocalFileUrl(savedSrc)
            this.playbackRate = savedRate
            this.audio.playbackRate = savedRate
            const audio = this.audio

            if (this.audio !== audio || this._playRequestId !== requestId) return
            this.audio.load()

            await this.rebuildAudioGraph()

            if (wasPlaying) {
                if (this.audio !== audio || this._playRequestId !== requestId) return
                audio.currentTime = savedTime
                await this._startAudioPlayback(audio, requestId)
            }
        },
        async setupEqChain() {
            if (!this._hasAudioSource()) return
            await this.resetAudioElement()
        },
        teardownEqChain() {
            return this.setupEqChain()
        },
        async playSong(song, list = [], options = {}) {
            if (!song || !song.id) return
            this.initAudio()
            const audio = this.audio
            const requestId = ++this._playRequestId
            const isCurrentRequest = () => this._playRequestId === requestId && this.audio === audio
            this.playbackLoading = true
            // Unlock the audio context while the click still has user activation.
            this.rebuildAudioGraph().then(() => this._resumeAudioContexts()).catch(error => console.error('Audio initialization error:', error))

            const incomingQueueItemId = song.queueItemId

            // 同一首歌再次点击：直接从头播放，不重新设置 src（避免浏览器忽略重复 src 导致无反应）
            if (!options.suppressQualityPrompt && !options.forceResolve && this.currentSong && this.currentSong.id === song.id && this.currentSong.platform === song.platform && this._hasAudioSource()) {
                if (list.length > 0) {
                    this.playlist = this._normalizeQueue(list)
                    this.currentIndex = incomingQueueItemId
                        ? this.playlist.findIndex(s => s.queueItemId === incomingQueueItemId)
                        : this.playlist.findIndex(s => s.id === song.id)
                    this._resetShuffleState()
                }
                try {
                    audio.currentTime = 0
                    await this._startAudioPlayback(audio, requestId)
                } catch (e) { console.error('Replay same song fail:', e) }
                finally { if (isCurrentRequest()) this.playbackLoading = false }
                return
            }

            audio.pause()
            this.isPlaying = false

            // 清空旧歌曲的歌词缓存，防止切歌时闪烁上一首的歌词
            this.lyrics = []
            this.yrcLyrics = null

            // Update playlist if provided, otherwise ensure song is in current playlist
            if (list.length > 0) {
                this.playlist = this._normalizeQueue(list)
                this.currentIndex = incomingQueueItemId
                    ? this.playlist.findIndex(s => s.queueItemId === incomingQueueItemId)
                    : this.playlist.findIndex(s => s.id === song.id)
                if (this.currentIndex < 0) this.currentIndex = this.playlist.findIndex(s => s.id === song.id)
                this._resetShuffleState()
            } else {
                const index = incomingQueueItemId
                    ? this.playlist.findIndex(s => s.queueItemId === incomingQueueItemId)
                    : this.playlist.findIndex(s => s.id === song.id)
                if (index === -1) {
                    this.playlist.push({ ...song, queueItemId: incomingQueueItemId || makeQueueItemId() })
                    this.currentIndex = this.playlist.length - 1
                } else {
                    this.currentIndex = index
                }
            }

            try {
                let url = song.url
                let neteasePlayback = null
                const isLocal = typeof song.id === 'string' && song.id.startsWith('local-')
                const isCloud = typeof song.id === 'string' && song.id.startsWith('cloud-')
                const isQishui = song.platform === 'qishui'
                let sodaPlayback = null
                const isQQ = song.platform === 'qq' || (song.songmid && !isLocal && !isCloud)
                const isKugou = song.platform === 'kugou' || (song.hash && !isLocal && !isCloud && !isQQ)
                const platform = isQishui ? 'qishui' : isQQ ? 'qq' : isKugou ? 'kugou' : 'netease'
                const labels = isQishui ? QISHUI_QUALITY_LABELS : isQQ ? QQ_QUALITY_LABELS : isKugou ? KUGOU_QUALITY_LABELS : NETEASE_QUALITY_LABELS
                const key = isQishui ? 'qishui_music_quality' : isQQ ? 'qq_music_quality' : isKugou ? 'kugou_music_quality' : 'music_quality'
                const savedQuality = localStorage.getItem(key)
                const selectedQuality = platform === getCurrentPlatform() && this.quality in labels ? this.quality
                    : savedQuality in labels ? savedQuality : isQishui ? 'auto' : isQQ || isKugou ? '128' : 'standard'
                // A normalized song carries its previous URL. Quality switching
                // must resolve a fresh grant, while local/cloud URLs remain valid.
                if (options.forceResolve && !isLocal && !isCloud) url = ''

                if (isQishui) {
                    sodaPlayback = await qishuiInvoke('playback', { id: String(song.qishuiId || song.id), quality: selectedQuality })
                    if (!isCurrentRequest()) return
                    url = sodaPlayback.url
                    song = { ...song, ...sodaPlayback.track }
                    const label = qishuiQualityLabel(sodaPlayback.quality)
                    if (!options.suppressQualityPrompt && sodaPlayback.requestedQuality !== 'auto' && sodaPlayback.requestedQuality !== sodaPlayback.quality) useMessageStore().info(`所选音质未获授权或暂无资源，已回退至${label}`)
                    else if (!options.suppressQualityPrompt) useMessageStore().info(sodaPlayback.preview ? `汽水试听 · ${Math.round(sodaPlayback.duration)} 秒片段` : `汽水音乐 · ${label}`)
                } else if (isQQ && !url) {
                    // QQ 音乐：通过 IPC 调用 qq:song-play 获取播放地址
                    // 必须传 cookie，否则 QQ 服务器返回空 URL + "暂无播放链接"
                    // 音质按用户选择 + 回退链尝试（实测 API 支持 128/320/m4a/flac/ape）
                    const songmid = song.songmid || song.id
                    // 从 qqUserStore 获取 cookie（QQ 播放链接需要登录态）
                    const { useQQUserStore } = await import('./qq-user')
                    const qqUserStore = useQQUserStore()
                    const cookie = qqUserStore.cookie || ''
                    const tryQualities = QQ_QUALITY_FALLBACK[selectedQuality] || ['128', '320']
                    let lastError = ''
                    for (const q of tryQualities) {
                        try {
                            const res = await qqSongPlay(songmid, q, cookie)
                            if (!isCurrentRequest()) return
                            // 真实返回结构（无 response 包裹）：{ data: { playUrl: { [songmid]: { url, error } } } }
                            const data = res?.data || res
                            const playUrlEntry = data?.playUrl?.[songmid] || data?.playUrl?.[String(songmid)] || {}
                            const playUrl = playUrlEntry?.url || data?.url || data?.midurlinfo?.[0]?.purl
                            if (playUrl && typeof playUrl === 'string') {
                                url = playUrl.startsWith('http') ? playUrl : `https:${playUrl}`
                                song = { ...song, fullDuration: playUrlEntry.fullDuration || song.fullDuration || (song.dt || 0) / 1000, streamQuality: playUrlEntry.quality || 'unknown', streamCodec: playUrlEntry.codec, streamBitrate: playUrlEntry.bitrate }
                                if (!options.suppressQualityPrompt) {
                                    if (song.streamQuality !== selectedQuality) {
                                        useMessageStore().info(`当前音质无资源，实际播放：${qualityLabel(song.streamQuality, platform)}`)
                                    } else {
                                        useMessageStore().info(`当前播放音质：${qualityLabel(song.streamQuality, platform)}`)
                                    }
                                }
                                break
                            }
                            // 记录错误信息（如"暂无播放链接"）
                            if (playUrlEntry?.error) lastError = playUrlEntry.error
                        } catch (e) {
                            console.error('[QQ] song-play error:', e)
                        }
                    }
                    if (!url) {
                        if (!isCurrentRequest()) return
                        // 区分错误原因：未登录 vs 版权限制
                        if (!cookie) {
                            useMessageStore().error(`播放失败：[${song.name}] 请先登录 QQ 音乐账号`)
                        } else {
                            useMessageStore().error(`播放失败：[${song.name}] ${lastError || '由于版权或 VIP 限制，QQ 音乐资源不可用'}`)
                        }
                        // Permission failures must stop here. Advancing through a
                        // VIP-only queue recursively floods the user with errors.
                        this.isPlaying = false
                        return
                    }
                } else if (isKugou && !url && kugouNativeBridge()?.invoke) {
                    let result, lastError = ''
                    try {
                        result=await resolveKugouPlayback(q=>kugouDirect('/song/url',{hash:song.hash||song.id,quality:q,album_id:song.album_id||'',album_audio_id:song.album_audio_id||''}),KUGOU_QUALITY_FALLBACK[selectedQuality]||['128'],isCurrentRequest)
                    } catch(error) { lastError=error.message }
                    if (!isCurrentRequest()) return
                    if (!result?.data?.url) {
                        useMessageStore().error(`播放失败：[${song.name}] ${lastError || '酷狗未授予播放权限，请在官方客户端查看账号或版权要求'}`)
                        this.isPlaying = false
                        return
                    }
                    if (result.data.accountNotice) useMessageStore().warning(result.data.accountNotice)
                    url = result.data.url
                    song = { ...song, streamQuality:result.data.quality, streamCodec:result.data.codec, streamBitrate:result.data.bitrate, streamSampleRate:result.data.sampleRate, fullDuration:Math.max(result.data.fullDuration || 0, song.fullDuration || 0, (song.dt || 0) / 1000), isPreview:result.data.is_trial }
                    if (!options.suppressQualityPrompt) useMessageStore().info(`当前播放音质：${qualityLabel(result.data.quality, platform)}`)
                } else if (isKugou && !url) {
                    // 酷狗概念版：旧版 /song/url 优先（新版 /song/url/new 存在音频加密无法解码）
                    const hash = song.hash || song.id
                    const album_audio_id = song.album_audio_id || ''
                    const album_id = song.album_id || ''
                    let resolvedUrl = ''
                    let resolvedQuality = 'unknown'
                    let resolvedStream = {}
                    const fallbackList = KUGOU_QUALITY_FALLBACK[selectedQuality] || ['128', '320']
                    // 实测 /song/url 响应字段：
                    //   url: [ "http://...", "http://..." ]  ← 数组，不是字符串
                    //   backupUrl: [ "http://..." ]
                    //   errcode: 20028 + error:"本次请求需要验证" 表示 dfid 缺失
                    //   status:1 表示成功
                    const pickKugouUrl = (data) => {
                        if (!data) return ''
                        // 响应可能是 { data: { url, ... } } 或扁平 { url, ... }
                        const d = data?.data && typeof data.data === 'object' ? data.data : data
                        // url 字段可能是数组或字符串
                        const u = d.url || d.urls
                        if (Array.isArray(u) && u.length) {
                            const first = u[0]
                            return typeof first === 'string' ? first : (first?.url || '')
                        }
                        if (typeof u === 'string' && u) return u
                        // backupUrl 数组兜底
                        if (Array.isArray(d.backupUrl) && d.backupUrl.length) {
                            return d.backupUrl[0] || ''
                        }
                        // 兼容 urls[0].url 结构
                        if (Array.isArray(d.urls) && d.urls[0]?.url) {
                            return d.urls[0].url
                        }
                        return ''
                    }
                    // 1. 旧版逐档请求（可正常播放）
                    let lastKugouErr = ''
                    const { useKugouUserStore } = await import('./kugou-user')
                    const hasVip = !!useKugouUserStore()?.profile?.isVip
                    console.log(`[Kugou] 开始播放: name=${song.name}, hash=${hash}, quality=${this.quality}, hasVip=${hasVip}, album_audio_id=${album_audio_id}, album_id=${album_id}`)
                    for (const q of fallbackList) {
                        try {
                            const oldRes = await kugouSongUrl(hash, q, album_id, album_audio_id)
                            const oldData = oldRes?.data || oldRes
                            // 打印完整请求参数和响应,便于排查 status:2 url_exists:false 问题
                            console.log(`[Kugou] /song/url 请求参数: hash=${hash}, quality=${q}, album_id=${album_id}, album_audio_id=${album_audio_id}`)
                            console.log(`[Kugou] /song/url quality=${q} 响应摘要:`, JSON.stringify({
                                errcode: oldData?.errcode,
                                error: oldData?.error,
                                status: oldData?.status,
                                url_exists: !!pickKugouUrl(oldData),
                                is_trial: oldData?.is_trial,
                                free_part: oldData?.free_part
                            }))
                            // 检查是否需要验证（dfid 缺失）
                            if (oldData?.errcode === 20028 || oldData?.error?.includes('需要验证')) {
                                console.warn('[Kugou] /song/url 需要验证，dfid 可能缺失，跳过此档')
                                lastKugouErr = '需要验证(dfid缺失)'
                                continue
                            }
                            // 记录错误信息（VIP/版权限制等）
                            if (oldData?.errcode && oldData.errcode !== 0) {
                                lastKugouErr = `errcode=${oldData.errcode}` + (oldData?.error ? `(${oldData.error})` : '')
                                console.warn(`[Kugou] /song/url quality=${q} errcode=${oldData.errcode}:`, oldData?.error || '')
                            }
                            const u = pickKugouUrl(oldData)
                            if (u) {
                                resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                resolvedStream = kugouStreamInfo(oldData.data || oldData)
                                resolvedQuality = resolvedStream.quality
                                break
                            }
                        } catch (e) {
                            console.error('[Kugou] song/url error:', e)
                        }
                    }
                    // 1.5 当带 album_audio_id 全部失败时,尝试不传 album_audio_id 重试
                    // 实测: 传 album_audio_id 会触发版权限制(status:3 url_exists:false)
                    //       不传 album_audio_id 反而能获取到 URL(status:1 url_exists:true)
                    // 原因: album_audio_id 触发了严格的版权校验,不传则用 hash 直接匹配资源
                    if (!resolvedUrl && album_audio_id) {
                        console.log('[Kugou] 带 album_audio_id 全部失败,尝试不传 album_audio_id 重试...')
                        for (const q of fallbackList) {
                            try {
                                const r = await kugouSongUrl(hash, q, album_id, '')
                                const d = r?.data || r
                                console.log(`[Kugou] 无album_audio_id /song/url quality=${q} 响应摘要:`, JSON.stringify({
                                    status: d?.status,
                                    url_exists: !!pickKugouUrl(d)
                                }))
                                const u = pickKugouUrl(d)
                                if (u) {
                                    resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                    resolvedStream = kugouStreamInfo(d.data || d); resolvedQuality = resolvedStream.quality
                                    console.log(`[Kugou] 不传 album_audio_id 播放成功,使用 ${q} 音质`)
                                    break
                                }
                            } catch (e) {
                                console.error('[Kugou] 无album_audio_id song/url error:', e)
                            }
                        }
                    }
                    // 1.6 hash 修正：当所有音质都失败时，可能是 hash 指向了错误版本
                    // 实测：歌单返回的 hash 可能对应"俄语/英语"版本（trans_param.language 不匹配）
                    // 用 album_audio_id 重新搜索，找到正确版本的 hash
                    if (!resolvedUrl && album_audio_id) {
                        try {
                            console.log('[Kugou] hash 修正: 用歌名重新搜索获取正确 hash...')
                            // 用歌名搜索，从结果中找到 album_audio_id 匹配的歌曲
                            const searchRes = await kugouSearch(song.name, 1, 30, 'song')
                            const searchData = searchRes?.data || searchRes
                            const searchList = searchData?.info || searchData?.songs || searchData?.list || []
                            // 优先找 album_audio_id 完全匹配的歌曲
                            const matched = (Array.isArray(searchList) ? searchList : []).find(s =>
                                String(s.Audioid || s.album_audio_id || '') === String(album_audio_id)
                            )
                            if (matched) {
                                const newHash = matched.FileHash || matched.hash || ''
                                if (newHash && newHash !== hash) {
                                    console.log(`[Kugou] hash 修正: ${hash} → ${newHash} (album_audio_id=${album_audio_id})`)
                                    // 用新 hash 重试 /song/url
                                    for (const q of fallbackList) {
                                        try {
                                            const r = await kugouSongUrl(newHash, q, album_id, album_audio_id)
                                            const d = r?.data || r
                                            console.log(`[Kugou] hash修正后 /song/url quality=${q} 响应:`, JSON.stringify({
                                                status: d?.status,
                                                errcode: d?.errcode,
                                                url_exists: !!pickKugouUrl(d)
                                            }))
                                            if (d?.errcode === 20028) { continue }
                                            const u = pickKugouUrl(d)
                                            if (u) {
                                                resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                                resolvedStream = kugouStreamInfo(d.data || d); resolvedQuality = resolvedStream.quality
                                                // 更新 song 的 hash，后续播放/下载用新 hash
                                                song.hash = newHash
                                                this.currentSong.hash = newHash
                                                console.log(`[Kugou] hash 修正成功,使用新 hash 播放 ${q}`)
                                                break
                                            }
                                        } catch (e) {
                                            console.error('[Kugou] hash修正后 song/url error:', e)
                                        }
                                    }
                                } else if (newHash === hash) {
                                    console.log('[Kugou] hash 修正: 搜索到的 hash 与原 hash 相同,跳过')
                                }
                            } else {
                                console.log('[Kugou] hash 修正: 搜索结果中未找到 album_audio_id 匹配的歌曲')
                            }
                        } catch (e) {
                            console.warn('[Kugou] hash 修正失败:', e.message)
                        }
                    }
                    // 1.6 旧版+hash修正都失败：尝试试听版本
                    if (!resolvedUrl) {
                        if (!isCurrentRequest()) return
                        try {
                            const trialRes = await kugouSongUrl(hash, '128', album_id, album_audio_id, '30')
                            const trialData = trialRes?.data || trialRes
                            const u = pickKugouUrl(trialData)
                            if (u) {
                                resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                resolvedStream = kugouStreamInfo(trialData.data || trialData); resolvedQuality = resolvedStream.quality
                                song = { ...song, isPreview: true }
                                console.warn('[Kugou] 仅获取到试听版本，可能是 VIP 权限未生效或 cookie 失效')
                            }
                        } catch (e) {
                            console.warn('[Kugou] free_part trial failed:', e.message)
                        }
                    }
                    // 2. 旧版全部失败，尝试新版获取新 hash,再用新 hash 调旧版 /song/url
                    // 关键发现: /song/url/new 返回的 hash 可能与原始 hash 不同(指向可播放版本)
                    // 需要用新 hash 重新调 /song/url 才能获取播放 URL
                    if (!resolvedUrl) {
                        try {
                            const newRes = await kugouSongUrlNew(hash, album_audio_id)
                            const newData = newRes?.data || newRes

                            // 2a. 先尝试直接从 /song/url/new 响应中提取 URL
                            const newEntry = Array.isArray(newData) ? newData[0] : (newData?.[hash] || newData?.info?.[hash] || newData)
                            const newUrls = newEntry?.urls || newEntry?.qualities || []
                            console.log('[Kugou] /song/url/new 解析到 urls 数量:', Array.isArray(newUrls) ? newUrls.length : 0)
                            for (const q of fallbackList) {
                                const found = newUrls.find(u => (u.quality === q || u.hash_quality === q) && u.url)
                                if (found?.url) {
                                    resolvedUrl = found.url
                                    resolvedStream = kugouStreamInfo(found); resolvedQuality = resolvedStream.quality
                                    console.log(`[Kugou] /song/url/new 成功获取 ${q} 音质 URL`)
                                    break
                                }
                            }

                            // 2b. 如果直接提取 URL 失败,提取新 hash 用旧版 /song/url 重试
                            if (!resolvedUrl) {
                                // /song/url/new 响应可能是数组 [{hash, info, ...}] 或对象
                                const items = Array.isArray(newData) ? newData : [newEntry]
                                for (const item of items) {
                                    const newHash = item?.hash || item?.info?.hash || ''
                                    // 新 hash 必须与原 hash 不同才有意义
                                    if (newHash && newHash !== hash) {
                                        console.log(`[Kugou] /song/url/new 返回新 hash: ${hash} → ${newHash}, 重新调 /song/url`)
                                        for (const q of fallbackList) {
                                            try {
                                                const r = await kugouSongUrl(newHash, q, album_id, album_audio_id)
                                                const d = r?.data || r
                                                console.log(`[Kugou] 新hash /song/url quality=${q} 响应:`, JSON.stringify({
                                                    status: d?.status,
                                                    url_exists: !!pickKugouUrl(d)
                                                }))
                                                const u = pickKugouUrl(d)
                                                if (u) {
                                                    resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                                    resolvedStream = kugouStreamInfo(d.data || d); resolvedQuality = resolvedStream.quality
                                                    song.hash = newHash
                                                    this.currentSong.hash = newHash
                                                    console.log(`[Kugou] 新 hash 播放成功,使用 ${q} 音质`)
                                                    break
                                                }
                                            } catch (e) {
                                                console.error('[Kugou] 新hash song/url error:', e)
                                            }
                                        }
                                        // 新 hash 带 album_audio_id 失败,尝试不传 album_audio_id
                                        if (!resolvedUrl) {
                                            console.log('[Kugou] 新hash 带 album_audio_id 失败,尝试不传...')
                                            for (const q of fallbackList) {
                                                try {
                                                    const r = await kugouSongUrl(newHash, q, album_id, '')
                                                    const d = r?.data || r
                                                    const u = pickKugouUrl(d)
                                                    if (u) {
                                                        resolvedUrl = u.startsWith('http') ? u : `https:${u}`
                                                        resolvedStream = kugouStreamInfo(d.data || d); resolvedQuality = resolvedStream.quality
                                                        song.hash = newHash
                                                        this.currentSong.hash = newHash
                                                        console.log(`[Kugou] 新hash 不传 album_audio_id 播放成功,使用 ${q} 音质`)
                                                        break
                                                    }
                                                } catch (e) {
                                                    console.error('[Kugou] 新hash 无album_audio_id error:', e)
                                                }
                                            }
                                        }
                                        if (resolvedUrl) break
                                    }
                                }
                            }
                        } catch (e) {
                            console.warn('[Kugou] song/url/new fallback failed:', e.message)
                        }
                    }
                    if (!resolvedUrl) {
                        // 不自动 next，避免列表全是 VIP 时无限跳过
                        let errMsg = '酷狗资源不可用'
                        if (lastKugouErr) {
                            errMsg += `（${lastKugouErr}）`
                        } else if (hasVip) {
                            errMsg += '（该歌曲可能为独家版权,请尝试在酷狗官方 App 播放）'
                        } else {
                            errMsg += '（可能需要 VIP 或版权限制）'
                        }
                        useMessageStore().error(`播放失败：[${song.name}] ${errMsg}`)
                        this.isPlaying = false
                        return
                    }
                    url = resolvedUrl
                    song = { ...song, streamQuality: resolvedQuality, streamCodec: resolvedStream.codec, streamBitrate: resolvedStream.bitrate, streamSampleRate: resolvedStream.sampleRate }
                    if (!options.suppressQualityPrompt) {
                        if (resolvedQuality !== selectedQuality) {
                            useMessageStore().info(`当前音质无资源，已回退到：${qualityLabel(resolvedQuality, platform)}`)
                        } else {
                            useMessageStore().info(`当前播放音质：${qualityLabel(resolvedQuality, platform)}`)
                        }
                    }
                } else if (!url && !isLocal && !isCloud) {
                    // Hi-Res/高清环绕声等高阶音质多数歌曲无资源，逐级回退保证可播放
                    const tryLevels = neteasePlaybackLevels(selectedQuality, localStorage.getItem('music_quality'))
                    for (const lv of tryLevels) {
                        const res = await getSongUrl(song.id, lv)
                        if (!isCurrentRequest()) return
                        const songData = res.data?.[0] || res?.[0]
                        if (songData?.url) {
                            url = songData.url
                            if (song.platform === 'netease' || !song.platform) neteasePlayback = songData
                            const actual = neteaseStreamInfo(songData).quality
                            if (!options.suppressQualityPrompt) {
                                if (actual !== selectedQuality) {
                                    useMessageStore().info(`当前音质无资源，实际播放：${qualityLabel(actual, platform)}`)
                                } else {
                                    useMessageStore().info(`当前播放音质：${qualityLabel(actual, platform)}`)
                                }
                            }
                            break
                        }
                    }
                }

                if (!isCurrentRequest()) return
                if (!url && !isLocal) {
                    useMessageStore().error(`播放失败：[${song.name}] 由于版权或VIP限制，${qualityLabel(this.quality)} 音质资源不可用`)
                    this.isPlaying = false
                    return
                }

                // Normalize for display
                const normalized = {
                    id: song.id,
                    name: song.name,
                    artist: song.ar ? song.ar.map(a => a.name).join('/') :
                        (song.artists ? song.artists.map(a => a.name).join('/') :
                            (song.song?.artists ? song.song.artists.map(a => a.name).join('/') : (song.artist || '未知歌手'))),
                    al: song.al || (song.album || (song.song?.album || { name: '未知专辑', picUrl: '' })),
                    // QQ 歌曲: duration 初始设为 0,强制由 onloadedmetadata 用 audio.duration 填充
                    // (QQ API interval 字段单位不稳定,有时秒有时毫秒,导致 4000+ 分钟错误)
                    // 其他歌曲: dt(毫秒)/1000 = 秒,本地歌曲直接用 duration(秒)
                    duration: isQishui ? sodaPlayback.duration : isQQ ? 0 : (isLocal ? (song.duration || song.dt / 1000 || 0) : ((song.dt || (song.song?.duration || 0)) / 1000)),
                    url: url,
                    path: song.path,
                    // QQ 平台标识：用于切歌时识别 QQ 歌曲、获取歌词、预加载
                    platform: song.platform || (isQQ ? 'qq' : ''),
                    songmid: song.songmid,
                    songid: song.songid || 0,
                    qishuiId: isQishui ? String(song.qishuiId || song.id) : undefined,
                    isPreview: isQishui ? sodaPlayback.preview : isKugou ? !!song.isPreview : !!neteasePlayback?.freeTrialInfo,
                    fullDuration: isQishui ? sodaPlayback.fullDuration : isKugou ? song.fullDuration : isQQ ? song.fullDuration || (song.dt || 0) / 1000 : neteasePlayback ? (neteasePlayback.time || song.dt || 0) / 1000 : undefined,
                    lyricOffsetMs: isQishui ? sodaPlayback.offsetMs : 0,
                    streamQuality: isQishui ? sodaPlayback.quality : isQQ || isKugou ? song.streamQuality || 'unknown' : neteasePlayback ? neteaseStreamInfo(neteasePlayback).quality : 'unknown',
                    availableQualities: isQishui ? sodaPlayback.availableQualities : undefined,
                    streamBitrate: isQishui ? sodaPlayback.bitrate : neteasePlayback ? neteaseStreamInfo(neteasePlayback).bitrate : song.streamBitrate,
                    streamCodec: isQishui ? sodaPlayback.codec : neteasePlayback ? neteaseStreamInfo(neteasePlayback).codec : song.streamCodec,
                    streamSampleRate: neteasePlayback ? neteaseStreamInfo(neteasePlayback).sampleRate : song.streamSampleRate,
                    streamError: '',
                    collected: isQishui ? !!song.collected : undefined,
                    downloadAllowed: isQishui ? true : undefined,
                    // 保留 QQ 歌曲的封面/专辑 mid/vid 等字段(切歌/显示封面/播放 MV 用)
                    picUrl: song.picUrl || song.al?.picUrl || '',
                    albummid: song.albummid || '',
                    albumid: song.albumid || 0,
                    album: song.album || song.al?.name || '',
                    vid: song.vid || '',
                    // 酷狗歌曲字段:收藏/评论/播放需要 hash/album_audio_id/mixsongid/album_id
                    hash: song.hash || '',
                    album_audio_id: song.album_audio_id || '',
                    mixsongid: song.mixsongid || '',
                    album_id: song.album_id || song.albumid || '',
                    // A fresh playback response can revoke a stale list/cache label.
                    isVip: isQishui ? sodaPlayback.track?.isVip ?? song.isVip ?? false : song.isVip || false,
                    vipPlayRequired: isQishui ? sodaPlayback.track?.isVip ?? song.vipPlayRequired ?? song.isVip ?? false : song.vipPlayRequired,
                    fee: song.fee ?? song.song?.fee ?? song.privilege?.fee,
                    vipDownloadOnly: isQishui ? !!(song.vipDownloadOnly || sodaPlayback.track?.vipDownloadOnly) : undefined,
                    mvHash: song.mvHash || ''
                }

                if (!normalized.al.picUrl) {
                    normalized.al.picUrl = song.picUrl || (song.song?.album?.picUrl || 'https://p2.music.126.net/6y-U6QnSjd_5419m1B0R_g==/109951165034938831.jpg?param=300y300')
                }
                // QQ 歌曲:确保 al.picUrl 与顶层 picUrl 一致(底部播放条/歌曲详情用 al.picUrl)
                if (isQQ && normalized.picUrl && !normalized.al.picUrl) {
                    normalized.al.picUrl = normalized.picUrl
                }

                normalized.queueItemId = this.playlist[this.currentIndex]?.queueItemId || song.queueItemId || makeQueueItemId()
                this.currentSong = normalized
                // 切歌即推送新元数据：标题/歌手/专辑/封面发布给系统媒体会话（SMTC）
                this._updateMediaSessionMetadata()
                // Web Audio requires a CORS-enabled response even for our local
                // custom protocol. Without this Chromium silences the source.
                this.audio.crossOrigin = "anonymous"

                this.audio.src = normalizeLocalFileUrl(url)
                this.audio.playbackRate = this.playbackRate

                await this._applyAudioDevice()
                if (!isCurrentRequest()) return

                this.audio.load()

                // 重建 audio graph（统一使用 createMediaElementSource）
                await this.rebuildAudioGraph()
                if (!isCurrentRequest()) return

                // 每次新播放/重新播放都强制回到歌曲开头
                this.audio.currentTime = 0

                try {
                    if (options.startPaused) {
                        if (audio.readyState < 1) await new Promise((resolve, reject) => {
                            const finish = error => { clearTimeout(timer); audio.removeEventListener('loadedmetadata', loaded); audio.removeEventListener('error', failed); error ? reject(error) : resolve() }
                            const loaded = () => finish(), failed = () => finish(new Error('音源加载失败'))
                            const timer = setTimeout(() => finish(new Error('音源加载超时')), 15000)
                            audio.addEventListener('loadedmetadata', loaded, { once: true }); audio.addEventListener('error', failed, { once: true })
                        })
                        if (!isCurrentRequest()) return
                    } else if (!await this._startAudioPlayback(audio, requestId)) return
                    if (!isCurrentRequest()) return
                    if (Number.isFinite(options.startPosition)) this.seek(Math.max(0, Math.min(options.startPosition, Number.isFinite(audio.duration) ? Math.max(0, audio.duration - 0.25) : options.startPosition)))
                    this.playbackLoading = false
                } catch (error) {
                    if (!isCurrentRequest()) return
                    if (!options.forceResolve && !isLocal && !isCloud) {
                        console.warn('[Playback] Stream failed; retrying once with a fresh URL:', error.message)
                        return this.playSong(song, [], { ...options, forceResolve: true, suppressQualityPrompt: true })
                    }
                    this.isPlaying = false
                    this.currentSong.streamError = '音源加载或解码失败，请更换音质后重试'
                    console.error('Playback fail:', error)
                    if (isLocal) {
                        useMessageStore().error('本地文件加载失败，请确定文件路径正确且协议已注册。')
                    } else useMessageStore().error('音源加载或解码失败，请更换音质后重试')
                    return
                }

                // 获取歌词逻辑：
                // - 本地音乐：检查本地歌词文件 → 无YRC则弹窗选择歌词源
                // - 云音乐：从云端 lyricUrl 拉取歌词 → 无YRC则弹窗选择歌词源（和本地同规格）
                // - 线上歌曲：缓存 → QQ匹配 → 网易云回退
                // - QQ 歌曲：静默自动加载(和网易云同规格,不弹窗)
                //   流程:缓存 → QQ 歌词源自动匹配 → 网易云 API 回退 → 都失败显示"纯音乐"
                // - 酷狗歌曲：静默走酷狗歌词源 IPC（按 hash 直接获取，不走 QQ 优先）
                if (isQishui) {
                    this.lyrics = []; this.yrcLyrics = null
                    if (sodaPlayback.lrc) this.parseLyrics(sodaPlayback.lrc, sodaPlayback.tlrc || '')
                    if (sodaPlayback.yrc) this.parseYrcLyrics(sodaPlayback.yrc, sodaPlayback.tlrc || '')
                    this.lyricSource = 'qishui'
                } else if (isKugou) {
                    ;(async () => {
                        try {
                            const hash = song.hash || song.id
                            const cacheKey = `lyric_cache_kugou_${hash}`
                            // 1. 先读 localStorage 缓存
                            const cachedLyric = localStorage.getItem(cacheKey)
                            if (cachedLyric) {
                                try {
                                    const cached = JSON.parse(cachedLyric)
                                    if (cached.yrc) this.parseYrcLyrics(cached.yrc, cached.ytlrc || cached.trans || '')
                                    if (cached.lrc) this.parseLyrics(cached.lrc, cached.tlrc || cached.trans || '')
                                    this.lyricSource = 'kugou'
                                    console.log(`--- [Lyric] Kugou 缓存命中: ${normalized.name}`)
                                    return
                                } catch (e) { /* ignore */ }
                            }
                            // 2. 调 IPC getKugouLyric(hash) 静默获取
                            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
                            if (bridge && bridge.getKugouLyric) {
                                try {
                                    const res = await bridge.getKugouLyric({ hash })
                                    if (res && (res.lrc || res.yrc)) {
                                        if (res.yrc) this.parseYrcLyrics(res.yrc, res.trans || '')
                                        if (res.lrc) this.parseLyrics(res.lrc, res.trans || '')
                                        this.lyricSource = 'kugou'
                                        // 写入缓存
                                        try {
                                            localStorage.setItem(cacheKey, JSON.stringify({
                                                lrc: res.lrc || '',
                                                yrc: res.yrc || '',
                                                tlrc: res.trans || '',
                                                ytlrc: res.trans || ''
                                            }))
                                        } catch (e) { /* ignore */ }
                                        console.log(`--- [Lyric] Kugou 自动获取成功: ${normalized.name}`)
                                        return
                                    }
                                } catch (e) {
                                    console.warn('[Lyric] Kugou IPC 异常:', e.message)
                                }
                            }
                            // 3. 都失败：显示"纯音乐"(不弹窗,与 QQ 一致)
                            console.log(`--- [Lyric] Kugou 歌曲无歌词,显示纯音乐: ${normalized.name}`)
                            this.lyrics = [{ time: 0, text: '纯音乐，请欣赏' }]
                            this.yrcLyrics = null
                            this.lyricSource = ''
                        } catch (err) {
                            console.error('[Lyric] Kugou lyric error:', err)
                            if (!this.lyrics.length) this.lyrics = []
                        }
                    })()
                } else if (isQQ) {
                    ;(async () => {
                        try {
                            const songmid = song.songmid || song.id
                            const cacheKey = `lyric_cache_qq_${songmid}`
                            // 1. 先读 localStorage 缓存
                            const cachedLyric = localStorage.getItem(cacheKey)
                            if (cachedLyric) {
                                try {
                                    const cached = JSON.parse(cachedLyric)
                                    if (cached.yrc) this.parseYrcLyrics(cached.yrc, cached.ytlrc || '')
                                    if (cached.lrc) this.parseLyrics(cached.lrc, cached.tlrc || '')
                                    this.lyricSource = 'qq'
                                    console.log(`--- [Lyric] QQ 缓存命中: ${normalized.name}`)
                                    return
                                } catch (e) { /* ignore */ }
                            }
                            // 2. 无缓存：通过 IPC 静默匹配 QQ 歌词源(不弹窗)
                            //    searchAndFetchQQ 内部用歌名+歌手+时长匹配,命中后直接返回 lrc/yrc/trans
                            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
                            const cleanArtist = String(normalized.artist).replace(/未知歌手|Unknown Artist/g, '').trim()
                            // Fetch by the current QQ ID before cross-catalog name matching.
                            // The main process also returns existing QRC word timing for this ID.
                            try {
                                const exact = await qqLyric(songmid, 0)
                                if (!isCurrentRequest()) return
                                if (exact?.code === 0 && (exact.lrc || exact.yrc)) {
                                    if (exact.yrc) this.parseYrcLyrics(exact.yrc, exact.trans || '')
                                    if (exact.lrc) this.parseLyrics(exact.lrc, exact.trans || '')
                                    this.lyricSource = 'qq'
                                    try { localStorage.setItem(cacheKey, JSON.stringify({ lrc: exact.lrc || '', yrc: exact.yrc || '', tlrc: exact.trans || '', ytlrc: exact.trans || '' })) } catch { /* storage may be full */ }
                                    return
                                }
                            } catch { if (!isCurrentRequest()) return }
                            if (bridge && bridge.getQQLyric) {
                                try {
                                    const res = await bridge.getQQLyric({
                                        songName: normalized.name,
                                        artist: cleanArtist,
                                        duration: normalized.duration
                                    })
                                    if (!isCurrentRequest()) return
                                    if (res && res.matched && (res.lrc || res.yrc)) {
                                        if (res.yrc) this.parseYrcLyrics(res.yrc, res.trans || '')
                                        if (res.lrc) this.parseLyrics(res.lrc, res.trans || '')
                                        this.lyricSource = 'qq'
                                        // 写入缓存
                                        try {
                                            localStorage.setItem(cacheKey, JSON.stringify({
                                                lrc: res.lrc || '',
                                                yrc: res.yrc || '',
                                                tlrc: res.trans || '',
                                                ytlrc: res.trans || ''
                                            }))
                                        } catch (e) { /* ignore */ }
                                        console.log(`--- [Lyric] QQ 自动匹配成功: ${normalized.name}`)
                                        return
                                    }
                                } catch (e) {
                                    console.warn('[Lyric] QQ 自动匹配异常:', e.message)
                                }
                            }
                            // 3. QQ 匹配失败：尝试网易云 API 回退(用歌名+歌手搜索,取第一条歌词)
                            try {
                                const searchRes = await cloudSearch({
                                    keywords: `${normalized.name} ${cleanArtist}`.trim(),
                                    limit: 5
                                })
                                if (!isCurrentRequest()) return
                                const neteaseSong = searchRes?.body?.result?.songs?.[0]
                                if (neteaseSong && neteaseSong.id) {
                                    const lyricRes = await getNewLyric(neteaseSong.id)
                                    if (!isCurrentRequest()) return
                                    const lrc = lyricRes?.lrc?.lyric || ''
                                    const yrc = lyricRes?.yrc?.lyric || ''
                                    const tlc = lyricRes?.tlyric?.lyric || ''
                                    if (yrc) {
                                        this.parseYrcLyrics(yrc, tlc)
                                        this.lyricSource = 'netease'
                                    } else if (lrc) {
                                        this.parseLyrics(lrc, tlc)
                                        this.lyricSource = 'netease'
                                    }
                                    if (lrc || yrc) {
                                        // 写入缓存
                                        try {
                                            localStorage.setItem(cacheKey, JSON.stringify({
                                                lrc, yrc, tlrc: tlc, ytlrc: tlc
                                            }))
                                        } catch (e) { /* ignore */ }
                                        console.log(`--- [Lyric] QQ 歌曲走网易云回退成功: ${normalized.name}`)
                                        return
                                    }
                                }
                            } catch (e) {
                                console.warn('[Lyric] 网易云回退失败:', e.message)
                            }
                            // 4. 都失败：显示"纯音乐"(和网易云无歌词时的表现一致,不弹窗)
                            if (!isCurrentRequest()) return
                            console.log(`--- [Lyric] QQ 歌曲无歌词,显示纯音乐: ${normalized.name}`)
                            this.lyrics = [{ time: 0, text: '纯音乐，请欣赏' }]
                            this.yrcLyrics = null
                            this.lyricSource = ''
                        } catch (err) {
                            console.error('[Lyric] QQ lyric error:', err)
                            if (isCurrentRequest() && !this.lyrics.length) this.lyrics = []
                        }
                    })()
                } else if (isLocal && song.path) {
                    const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
                    let hasLocalLyric = false
                    let hasLocalYrc = false

                    // 1. 先检查本地是否有歌词文件
                    if (bridge && bridge.loadLocalLyric) {
                        const lRes = await bridge.loadLocalLyric(song.path)
                        if (!isCurrentRequest()) return
                        if (lRes.success) {
                            const content = lRes.lyric || ''
                            if (content.includes('---yrc---')) {
                                // 有逐词数据
                                const parts = content.split('---yrc---')
                                const lrcPart = parts[0].trim()
                                let yrcPart = parts[1] || ''
                                let ytlrcPart = ''
                                if (yrcPart.includes('---ytlrc---')) {
                                    const yrcParts = yrcPart.split('---ytlrc---')
                                    yrcPart = yrcParts[0].trim()
                                    ytlrcPart = yrcParts[1] ? yrcParts[1].trim() : ''
                                } else { yrcPart = yrcPart.trim() }
                                if (yrcPart) { this.parseYrcLyrics(yrcPart, ytlrcPart); hasLocalYrc = true }
                                if (lrcPart) this.parseLyrics(lrcPart)
                                this.lyricSource = 'local'
                                hasLocalLyric = true
                            } else {
                                // 检测是否为本地逐字 LRC 格式
                                const wordByWord = this.parseWordByWordLyrics(content)
                                if (wordByWord) {
                                    this.yrcLyrics = wordByWord.yrc
                                    this.lyrics = wordByWord.lrc
                                    this.lyricSource = 'local'
                                    hasLocalLyric = true
                                    hasLocalYrc = true
                                    useMessageStore().info(`使用本地逐字歌词:《${normalized.name}》`)
                                } else {
                                    // 普通歌词，直接用
                                    this.parseLyrics(content)
                                    this.lyricSource = 'local'
                                    hasLocalLyric = true
                                    useMessageStore().info(`使用本地歌词:《${normalized.name}》`)
                                }
                            }
                        }
                    }

                    // 2. 本地无 YRC 逐词歌词（只有普通歌词或完全无歌词）→ 触发多平台歌词选择弹窗
                    // 本地歌曲都需要弹窗让用户选歌词（QQ + 酷狗 + 网易云兜底）
                    if (!hasLocalYrc) {
                        const cleanArtist = String(normalized.artist).replace(/本地音乐|未知歌手|Unknown Artist/g, '').trim()
                        // 通过事件总线触发 LyricSelector 弹窗（QQ + 酷狗 + 网易云兜底）
                        window.dispatchEvent(new CustomEvent('show-lyric-selector', {
                            detail: {
                                songName: normalized.name,
                                artist: cleanArtist,
                                songPath: song.path,
                                duration: normalized.duration
                            }
                        }))
                    }
                } else if (isCloud) {
                    // 云音乐：和本地音乐同规格，只是歌词存储在云端（lyricUrl）
                    // 1. 从云端 lyricUrl 拉取歌词
                    let hasCloudYrc = false
                    if (song.lyricUrl) {
                        try {
                            const lyricRes = await fetch(song.lyricUrl)
                            const lyricText = await lyricRes.text()
                            if (lyricText) {
                                if (lyricText.includes('---yrc---')) {
                                    const parts = lyricText.split('---yrc---')
                                    const lrcPart = parts[0].trim()
                                    let yrcPart = parts[1] || ''
                                    let ytlrcPart = ''
                                    if (yrcPart.includes('---ytlrc---')) {
                                        const yrcParts = yrcPart.split('---ytlrc---')
                                        yrcPart = yrcParts[0].trim()
                                        ytlrcPart = yrcParts[1] ? yrcParts[1].trim() : ''
                                    } else { yrcPart = yrcPart.trim() }
                                    if (yrcPart) { this.parseYrcLyrics(yrcPart, ytlrcPart); hasCloudYrc = true }
                                    if (lrcPart) this.parseLyrics(lrcPart)
                                    this.lyricSource = 'cloud'
                                } else {
                                    const wordByWord = this.parseWordByWordLyrics(lyricText)
                                    if (wordByWord) {
                                        this.yrcLyrics = wordByWord.yrc
                                        this.lyrics = wordByWord.lrc
                                        hasCloudYrc = true
                                        this.lyricSource = 'cloud'
                                    } else {
                                        this.parseLyrics(lyricText)
                                        this.lyricSource = 'cloud'
                                    }
                                }
                            }
                        } catch (e) {
                            console.error('Cloud lyric load failed:', e)
                        }
                    }

                    // 2. 云端无 YRC 歌词 → 弹窗选择歌词源（和本地音乐一样的规格，不保存到云端）
                    if (!hasCloudYrc) {
                        const cleanArtist = String(normalized.artist).replace(/本地音乐|未知歌手|Unknown Artist/g, '').trim()
                        window.dispatchEvent(new CustomEvent('show-lyric-selector', {
                            detail: {
                                songName: normalized.name,
                                artist: cleanArtist,
                                songPath: '',
                                duration: normalized.duration
                            }
                        }))
                    }
                } else if (song.id && !isKugou) {
                    // 检查 Electron 本地文件缓存（优先级最高，支持离线）
                    // 注：kugou 歌曲已在 isKugou 分支处理，此处跳过避免误走 QQ 优先
                    const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
                    let fileCacheLoaded = false
                    
                    if (bridge && bridge.loadOnlineLyricCache) {
                        try {
                            const fileRes = await bridge.loadOnlineLyricCache(String(song.id))
                            if (fileRes.success && fileRes.lyric) {
                                console.log(`--- [Lyric] 从文件缓存加载: ${song.name}`)
                                
                                let cachedLrc = fileRes.lyric
                                let cachedTlrc = ''
                                let cachedYrc = ''
                                let cachedYtlrc = ''
                                
                                // 提取 yrc 逐词数据
                                if (cachedLrc.includes('---yrc---')) {
                                    const yrcParts = cachedLrc.split('---yrc---')
                                    cachedLrc = yrcParts[0]
                                    cachedYrc = yrcParts[1] || ''
                                    if (cachedYrc.includes('---ytlrc---')) {
                                        const ytParts = cachedYrc.split('---ytlrc---')
                                        cachedYrc = ytParts[0].trim()
                                        cachedYtlrc = ytParts[1] ? ytParts[1].trim() : ''
                                    } else {
                                        cachedYrc = cachedYrc.trim()
                                    }
                                }
                                
                                // 处理带 ---trans--- 标识的合并歌词
                                if (cachedLrc.includes('---trans---')) {
                                    const parts = cachedLrc.split('---trans---')
                                    cachedLrc = parts[0].trim()
                                    cachedTlrc = parts[1] ? parts[1].trim() : ''
                                }
                                
                                // 移除元数据头部（[ti:] [ar:] 等）
                                cachedLrc = cachedLrc.replace(/^\[ti:.*\]\n?/gm, '')
                                                   .replace(/^\[ar:.*\]\n?/gm, '')
                                                   .replace(/^\[id:.*\]\n?/gm, '')
                                                   .replace(/^\[saved:.*\]\n?/gm, '')
                                                   .trim()
                                
                                if (cachedYrc) {
                                    this.parseYrcLyrics(cachedYrc, cachedYtlrc)
                                }
                                if (cachedLrc) {
                                    this.parseLyrics(cachedLrc, cachedTlrc)
                                    fileCacheLoaded = true
                                }
                            }
                        } catch (e) {
                            console.error('File cache load error:', e)
                        }
                    }
                    
                    // 检查 localStorage 缓存（备用）
                    const cacheKey = `lyric_cache_${song.id}`
                    if (!fileCacheLoaded) {
                        const cachedLyric = localStorage.getItem(cacheKey)
                        if (cachedLyric) {
                            try {
                                const cached = JSON.parse(cachedLyric)
                                // 优先加载 yrc 逐词歌词
                                if (cached.yrc) {
                                    this.parseYrcLyrics(cached.yrc, cached.ytlrc || '')
                                }
                                if (cached.lrc) {
                                    this.parseLyrics(cached.lrc, cached.tlrc || '')
                                    console.log(`--- [Lyric] 使用localStorage缓存: ${cached.songName || song.name}`)
                                }
                            } catch (e) {
                                console.error('Lyric cache parse error:', e)
                            }
                        }
                    }
                    
                    // 线上歌曲：优先使用 QQ 歌词（匹配作者+歌名），不匹配则回退网易云
                    ;(async () => {
                        try {
                            let yrcRaw = '', ytlrcRaw = '', lrc = '', tlrc = ''
                            let usedQQ = false

                            // 1. 尝试 QQ 歌词（匹配作者+歌名+时长，不一致则跳过）
                            if (bridge && bridge.getQQLyric) {
                                try {
                                    const qqRes = await bridge.getQQLyric({
                                        songName: normalized.name,
                                        artist: normalized.artist,
                                        duration: normalized.duration // 秒
                                    })
                                    if (qqRes && qqRes.matched && (qqRes.lrc || qqRes.yrc)) {
                                        console.log(`--- [Lyric] 使用 QQ 音乐歌词: ${normalized.name}`)
                                        yrcRaw = qqRes.yrc || ''
                                        ytlrcRaw = qqRes.trans || ''
                                        lrc = qqRes.lrc || ''
                                        tlrc = qqRes.trans || ''
                                        usedQQ = true
                                        this.lyricSource = 'qq'
                                    }
                                } catch (e) {
                                    console.error('QQ lyric fetch failed:', e)
                                }
                            }

                            // 2. QQ 不匹配 → 回退网易云
                            if (!usedQQ) {
                                console.log(`--- [Lyric] QQ 未匹配，回退网易云: ${normalized.name}`)
                                const lRes = await getNewLyric(song.id)
                                yrcRaw = lRes.yrc?.lyric || ''
                                ytlrcRaw = lRes.ytlrc?.lyric || ''
                                lrc = lRes.lrc?.lyric || ''
                                tlrc = lRes.tlyric?.lyric || ''
                                this.lyricSource = 'netease'
                            }

                            // 3. 解析歌词
                            if (yrcRaw) {
                                this.parseYrcLyrics(yrcRaw, ytlrcRaw)
                                if (lrc) this.parseLyrics(lrc, tlrc)
                            } else if (lrc) {
                                this.yrcLyrics = null
                                this.parseLyrics(lrc, tlrc)
                            }

                            // 4. 保存到缓存（localStorage + Electron 本地文件）
                            if (lrc || yrcRaw) {
                                try {
                                    const lyricData = { lrc, tlrc, yrc: yrcRaw, ytlrc: ytlrcRaw, savedAt: Date.now(), songName: normalized.name }
                                    localStorage.setItem(cacheKey, JSON.stringify(lyricData))
                                } catch (e) { /* ignore */ }

                                if (bridge && bridge.saveOnlineLyric) {
                                    let saveLrc = lrc
                                    let saveTlrc = tlrc
                                    if (yrcRaw) {
                                        saveLrc = (tlrc ? `${lrc}\n---trans---\n${tlrc}` : lrc) + `\n---yrc---\n${yrcRaw}`
                                        if (ytlrcRaw) saveLrc += `\n---ytlrc---\n${ytlrcRaw}`
                                        saveTlrc = ''
                                    }
                                    bridge.saveOnlineLyric({
                                        songId: String(song.id),
                                        songName: normalized.name,
                                        artist: normalized.artist,
                                        lrc: saveLrc,
                                        tlrc: saveTlrc
                                    }).catch(e => console.error('File lyric save error:', e))
                                }
                            }
                        } catch (err) {
                            console.error('Lyrics error:', err)
                            if (!this.lyrics.length) this.lyrics = []
                        }
                    })()
                }

                this.checkIfLiked(song.id)
                this.addToRecent(normalized)
                return isCurrentRequest() ? { requestId, platform, songId: normalized.id } : undefined

            } catch (err) {
                if (!isCurrentRequest()) return
                this.isPlaying = false
                useMessageStore().error(err.message || '播放失败，请重试')
                console.error('playSong error:', err)
            } finally {
                if (isCurrentRequest()) this.playbackLoading = false
            }
        },
        async checkIfLiked(id) {
            this.isLiked = false
            if (!id) return
            if (this.currentSong?.platform === 'qishui') {
                const { useQishuiUserStore } = await import('./qishui-user')
                const user = useQishuiUserStore(), song = this.currentSong
                if (song.platform === 'qishui' && String(song.id) === String(id)) this.isLiked = user.isLoggedIn && (!!song.collected || user.likedIds.includes(String(id)))
                return
            }
            if (this.currentSong?.platform === 'qq') {
                const { useQQUserStore } = await import('./qq-user')
                const user = useQQUserStore(), identity = this.currentSong.songmid || id
                if (user.isLoggedIn && !user.likedLoaded) { try { await user.fetchLikedSongs() } catch {} }
                if ((this.currentSong.songmid || this.currentSong.id) === identity) this.isLiked = user.isSongLiked(this.currentSong)
                return
            }
            // 酷狗平台：通过 likedSongsHashes 判断
            if (this.currentSong?.platform === 'kugou') {
                const { useKugouUserStore } = await import('./kugou-user')
                const kugouUser = useKugouUserStore()
                // likedSongsHashes 为空时异步拉取一次
                if (kugouUser.isLoggedIn && kugouUser.likedPlaylistId && kugouUser.likedSongsHashes.length === 0) {
                    await kugouUser.fetchLikedSongs()
                }
                this.isLiked = kugouUser.isSongLiked(this.currentSong.hash)
                return
            }
            const { useUserStore } = await import('./user')
            const user = useUserStore()
            if (user.isLoggedIn) {
                this.isLiked = user.isSongLiked(id)
            }
        },
        async toggleLike() {
            if (!this.currentSong.id) return
            if (this.currentSong.platform === 'qishui') {
                const { useQishuiUserStore } = await import('./qishui-user')
                const song = this.currentSong
                try {
                    const liked = await useQishuiUserStore().toggleLike(song, this.isLiked)
                    if (this.currentSong.id === song.id && this.currentSong.platform === 'qishui') { this.isLiked = liked; this.currentSong.collected = liked }
                    useMessageStore().success(liked ? '已加入汽水收藏' : '已取消汽水收藏')
                } catch (e) { useMessageStore().error(e.message) }
                return
            }
            if (this.currentSong.platform === 'qq') {
                const { useQQUserStore } = await import('./qq-user')
                const song = this.currentSong
                const result = await useQQUserStore().toggleLikeSong(song)
                if (result.success && this.currentSong.id === song.id) this.isLiked = result.liked
                else if (!result.success) useMessageStore().error(result.message)
                return
            }
            // 酷狗平台：通过"我喜欢"歌单操作
            if (this.currentSong.platform === 'kugou') {
                const { useKugouUserStore } = await import('./kugou-user')
                const kugouUser = useKugouUserStore()
                const ok = await kugouUser.toggleLikeSong({
                    ...this.currentSong,
                    isLiked: this.isLiked
                })
                if (ok) {
                    this.isLiked = !this.isLiked
                    // 同步更新 likedSongsHashes
                    const hash = this.currentSong.hash
                    if (hash) {
                        if (this.isLiked) {
                            if (!kugouUser.likedSongsHashes.includes(hash)) {
                                kugouUser.likedSongsHashes.push(hash)
                            }
                        } else {
                            kugouUser.likedSongsHashes = kugouUser.likedSongsHashes.filter(h => h !== hash)
                        }
                    }
                }
                return
            }
            const { useUserStore } = await import('./user')
            const user = useUserStore()
            if (!user.isLoggedIn) { useMessageStore().warning('请先登录后再进行收藏'); return }

            try {
                const songId = this.currentSong.id
                const newStatus = !this.isLiked
                if (await user.setSongLiked(songId, newStatus)) {
                    if (String(this.currentSong.id) !== String(songId)) return
                    this.isLiked = newStatus
                    useMessageStore().success(newStatus ? '已添加到我喜欢的音乐' : '已取消喜欢')
                }
            } catch (e) {
                useMessageStore().error(e.message || '喜欢状态更新失败，请重试')
            }
        },
        updateFrequencyData() {
            if (this.analyser && this.dataArray) {
                this.analyser.getByteFrequencyData(this.dataArray)
                return this.dataArray
            }
            return null
        },
        updateTimeDomainData() {
            if (this.analyser && this.timeDataArray) {
                this.analyser.getByteTimeDomainData(this.timeDataArray)
                return this.timeDataArray
            }
            return null
        },
        // The analyser is part of the audible output chain, including in the tray.
        releaseVisualizerResources() {
            this._lastTimeUpdate = 0
        },
        async togglePlay() {
            if (this.playbackLoading || (this.audio && !this.audio.paused)) {
                ++this._playRequestId
                this.playbackLoading = false
                this.audio?.pause()
                this.isPlaying = false
                return
            }
            if (!this._hasAudioSource()) {
                if (this.currentSong?.id) return this.playSong(this.currentSong)
                return
            }
            const audio = this.audio
            const requestId = ++this._playRequestId
            this.playbackLoading = true
            try {
                await this.rebuildAudioGraph()
                await this._startAudioPlayback(audio, requestId)
            } catch (error) {
                if (this._playRequestId === requestId) this.isPlaying = false
                console.error('Resume playback failed:', error)
            } finally {
                if (this._playRequestId === requestId) this.playbackLoading = false
            }
        },
        setProgress(percent) {
            if (!this.audio || !this.currentSong.duration) return
            this.audio.currentTime = this.currentSong.duration * percent
            this._updateMediaSessionPositionState()
        },
        seek(time) {
            if (!this.audio) return
            this.audio.currentTime = time
            this._updateMediaSessionPositionState()
        },
        setVolume(vol) {
            this.volume = Math.max(0, Math.min(500, vol))
            this._applyVolume()
            if (this.audio && !this.audio.paused) this._resumeAudioContexts().catch(error => console.error('Audio context resume failed:', error))
        },
        // ===== 系统媒体会话（SMTC）桥接 =====
        // 把当前歌曲的标题/歌手/专辑/封面/进度发布给 Windows 系统媒体控制，
        // 任务栏媒体控制器（AF Media Bar 等）、系统媒体浮层、媒体键即可显示完整信息并远程控制。
        // 注意：audio 走了 WebAudio 建图（EQ/增强）不影响 SMTC——它基于媒体元素而非输出流。
        _updateMediaSessionMetadata() {
            if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
            const s = this.currentSong
            if (!s || !s.id) return
            // 封面取大图：网易云 URL 常带 ?param=64y64 之类的小图参数，去掉后统一请求 512
            let cover = s.al?.picUrl || s.picUrl || ''
            if (cover && /music\.126\.net/.test(cover)) {
                cover = cover.split('?')[0] + '?param=512y512'
            }
            // 歌手串去掉括号别名（如 "Michita (ミチタ)" → "Michita"）：AF Media Bar 等任务栏
            // 媒体工具拿这份元数据去词源做相似度匹配搜歌词，括号别名会拉低评分导致搜不到词。
            // 只清洗发布给系统的这份，应用内显示不变
            const cleanArtist = (s.artist || '')
                .replace(/\s*[（(][^（）()]*[）)]/g, '')
                .trim() || '未知歌手'
            try {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: s.name || '未知歌曲',
                    artist: cleanArtist,
                    album: s.al?.name || s.album || '',
                    artwork: cover ? [{ src: cover, sizes: '512x512' }] : []
                })
            } catch (e) { /* 个别环境 MediaMetadata 不可用，静默降级 */ }
        },
        _updateMediaSessionPositionState() {
            if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !this.audio) return
            const dur = this.audio.duration
            // duration 无效（未加载/直播流）时不推送，避免抛错
            if (!dur || !isFinite(dur)) return
            try {
                navigator.mediaSession.setPositionState({
                    duration: dur,
                    playbackRate: this.audio.playbackRate || 1,
                    position: Math.min(this.audio.currentTime || 0, dur)
                })
            } catch (e) { /* position 越界等非法状态浏览器会抛错，等下次 timeupdate 纠正 */ }
        },
        _setMediaSessionPlaybackState(state) {
            if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
            try { navigator.mediaSession.playbackState = state } catch (e) {}
        },
        _initMediaSessionHandlers() {
            if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
            // 控制按钮是全局注册（与具体 audio 元素无关），只在首次 initAudio 时挂一次
            if (this._msHandlersReady) return
            this._msHandlersReady = true
            const ms = navigator.mediaSession
            // setActionHandler 对不支持的名称会抛 NotSupportedError，逐个兜住
            const safeSet = (name, fn) => { try { ms.setActionHandler(name, fn) } catch (e) {} }
            // 系统控制统一转发到 store 现有方法，保证与 UI/歌单/播放模式状态一致
            safeSet('play', () => { if (!this.isPlaying) this.togglePlay() })
            safeSet('pause', () => { if (this.isPlaying) this.togglePlay() })
            safeSet('previoustrack', () => this.prev())
            safeSet('nexttrack', () => this.next())
            safeSet('seekto', (details) => {
                if (details?.seekTime != null && isFinite(details.seekTime)) this.seek(details.seekTime)
            })
            safeSet('seekbackward', (details) => {
                if (this.audio) this.seek(Math.max(0, this.audio.currentTime - (details?.seekOffset || 10)))
            })
            safeSet('seekforward', (details) => {
                if (this.audio?.duration) this.seek(Math.min(this.audio.duration - 1, this.audio.currentTime + (details?.seekOffset || 10)))
            })
        },
        _preloadNextSong() {
            if (this.playlist.length === 0) return
            let nextIndex = (this.currentIndex + 1) % this.playlist.length
            if (this.playMode === 2) {
                const candidates = this.playlist.map((_, index) => index).filter(index => index !== this.currentIndex)
                if (candidates.length) nextIndex = candidates[Math.floor(Math.random() * candidates.length)]
            }
            if (this.playMode === 1) return // 单曲循环不需要预加载
            // 清理上一次的预加载 Audio 对象，避免内存泄漏
            if (this._preloadAudio) {
                try { this._preloadAudio.src = ''; this._preloadAudio.load() } catch (e) {}
                this._preloadAudio = null
            }
            const nextSong = this.playlist[nextIndex]
            if (!nextSong || !nextSong.id || nextSong.platform === 'qishui') return
            const isLocal = String(nextSong.id).startsWith('local-')
            if (isLocal) return // 本地歌曲不预加载（路径协议已注册，加载快）
            const isQQ = nextSong.platform === 'qq' || !!nextSong.songmid
            const isKugou = nextSong.platform === 'kugou' || (!!nextSong.hash && !isQQ)
            const preload = new Audio()
            preload.crossOrigin = 'anonymous'
            preload.preload = 'auto'
            this._preloadAudio = preload
            if (isQQ) {
                // QQ 歌曲：通过 IPC 获取播放地址（需传 cookie）
                Promise.all([
                    import('../api/qq'),
                    import('./qq-user')
                ]).then(([{ qqSongPlay }, { useQQUserStore }]) => {
                    const songmid = nextSong.songmid || nextSong.id
                    const cookie = useQQUserStore().cookie || ''
                    return qqSongPlay(songmid, this.quality || '128', cookie)
                }).then(res => {
                    if (this._preloadAudio !== preload) return
                    const data = res?.data || res
                    const songmid = nextSong.songmid || nextSong.id
                    // 真实返回结构：{ data: { playUrl: { [songmid]: { url, error } } } }
                    const playUrlEntry = data?.playUrl?.[songmid] || data?.playUrl?.[String(songmid)] || {}
                    const url = playUrlEntry?.url || data?.url || data?.midurlinfo?.[0]?.purl
                    if (url && typeof url === 'string') {
                        preload.src = url.startsWith('http') ? url : `https:${url}`
                        preload.load()
                    }
                }).catch(e => console.error('[Preload] QQ song error:', e))
            } else if (isKugou) {
                if(kugouNativeBridge()?.invoke) {
                    const preference=localStorage.getItem('kugou_music_quality')||'128'
                    resolveKugouPlayback(q=>kugouDirect('/song/url',{hash:nextSong.hash||nextSong.id,quality:q,album_id:nextSong.album_id||'',album_audio_id:nextSong.album_audio_id||''}),KUGOU_QUALITY_FALLBACK[preference]||['128'],()=>this._preloadAudio===preload).then(result=>{
                        if(this._preloadAudio===preload&&result?.data?.url){preload.src=result.data.url;preload.load()}
                    }).catch(()=>{})
                    return
                }
                // 酷狗歌曲预加载：旧版 /song/url 优先（新版有加密无法解码）
                import('../api/kugou').then(({ kugouSongUrl }) => {
                    const hash = nextSong.hash || nextSong.id
                    const fallbackList = KUGOU_QUALITY_FALLBACK[this.quality] || ['128', '320']
                    // /song/url 响应 url 是数组（不是字符串），backupUrl 是备用数组
                    const pickPreloadUrl = (data) => {
                        if (!data) return ''
                        const u = data.url
                        if (Array.isArray(u) && u.length) return u[0] || ''
                        if (typeof u === 'string' && u) return u
                        if (Array.isArray(data.backupUrl) && data.backupUrl.length) return data.backupUrl[0] || ''
                        if (Array.isArray(data.urls) && data.urls[0]?.url) return data.urls[0].url
                        return ''
                    }
                    // 逐档请求旧版，拿到第一个有 url 的就用于预加载
                    return (async () => {
                        for (const q of fallbackList) {
                            try {
                                const res = await kugouSongUrl(hash, q, nextSong.album_id || '', nextSong.album_audio_id || '')
                                const data = res?.data || res
                                // 检查是否需要验证（dfid 缺失）
                                if (data?.errcode === 20028 || data?.error?.includes('需要验证')) continue
                                const u = pickPreloadUrl(data)
                                if (u) {
                                    return u.startsWith('http') ? u : `https:${u}`
                                }
                            } catch (e) { /* continue */ }
                        }
                        return ''
                    })()
                }).then(u => {
                    if (this._preloadAudio !== preload) return
                    if (u) {
                        preload.src = u
                        preload.load()
                    }
                }).catch(e => console.error('[Preload] Kugou song error:', e))
            } else {
                // 网易云歌曲
                import('../api').then(({ getSongUrl }) => {
                    getSongUrl(nextSong.id, this.quality).then(res => {
                        // 切歌后可能已过期，检查引用是否仍然有效
                        if (this._preloadAudio === preload) {
                            const url = res.data?.[0]?.url
                            if (url) { preload.src = url; preload.load() }
                        }
                    })
                })
            }
        },
        playNow(song, list = []) {
            // 手动点播代表新的播放意图，不应沿用上一轮随机池或随机返回历史。
            this._resetShuffleState()
            return this.playSong(song, list)
        },
        // Native click counts follow the system double-click interval.
        handleSongClick(song, list = [], event = null) {
            if (!song || !song.id) return
            if (!event) return this.playNow(song, list)
            const mode = useSettingsStore().songClickMode
            if (mode === 'double' ? event.detail === 2 : event.detail <= 1) {
                return this.playNow(song, list)
            }
        },
        enqueue(songs) {
            // 每次加入都创建新的队列项，允许同一首歌重复排入且可分别拖动/移除。
            const items = this._normalizeQueue(Array.isArray(songs) ? songs : [songs], false)
            if (!items.length) return
            const wasEmpty = this.playlist.length === 0
            this.playlist.push(...items)
            this._resetShuffleState()
            if (wasEmpty && this.currentIndex < 0) {
                return this.playSong(this.playlist[0])
            }
            return items
        },
        playNext(songs) {
            const items = this._normalizeQueue(Array.isArray(songs) ? songs : [songs], false)
            if (!items.length) return
            const insertAt = this.currentIndex >= 0 ? this.currentIndex + 1 : this.playlist.length
            this.playlist.splice(insertAt, 0, ...items)
            this._resetShuffleState()
            return items
        },
        removeFromQueue(index) {
            if (index < 0 || index >= this.playlist.length || index === this.currentIndex) return false
            this.playlist.splice(index, 1)
            if (index < this.currentIndex) this.currentIndex--
            this._resetShuffleState()
            return true
        },
        clearUpcoming() {
            if (this.currentIndex < 0) return
            this.playlist.splice(this.currentIndex + 1)
            this._resetShuffleState()
        },
        next() {
            if (this.playlist.length === 0) return

            let nextIndex = this.currentIndex
            if (this.playMode === 2) { // Random
                nextIndex = this._getRandomNextIndex()
            } else if (this.playMode === 1) { // Loop single
                if (this.audio) {
                    this.audio.currentTime = 0
                    this.audio.play().catch(() => {})
                }
                return
            } else { // Sequence
                nextIndex = (this.currentIndex + 1) % this.playlist.length
            }

            this.playSong(this.playlist[nextIndex])
        },
        prev() {
            if (this.playlist.length === 0) return
            if (this.audio && this.audio.currentTime > 3) {
                this.audio.currentTime = 0
                return
            }
            let prevIndex
            if (this.playMode === 2 && this.shuffleHistory.length) {
                prevIndex = this.shuffleHistory.pop()
                if (prevIndex < 0 || prevIndex >= this.playlist.length || prevIndex === this.currentIndex) {
                    prevIndex = null
                }
            }
            if (prevIndex == null) prevIndex = (this.currentIndex - 1 + this.playlist.length) % this.playlist.length
            this.playSong(this.playlist[prevIndex])
        },
        togglePlayMode() {
            this.playMode = (this.playMode + 1) % 3
            this._resetShuffleState()
        },
        clearPlaylist() {
            ++this._playRequestId
            this.playbackLoading = false
            this.playlist = []
            this.currentIndex = -1
            this._resetShuffleState()
            this.currentSong = {
                id: null,
                name: '歌曲名',
                artist: '歌手',
                al: { name: '专辑', picUrl: '' },
                duration: 0
            }
            if (this.audio) {
                this.audio.pause()
                this.audio.removeAttribute('src')
                this.audio.load()
            }
            this.isPlaying = false
            // 清空系统媒体会话元数据：避免媒体栏还显示已移除歌曲的信息
            if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
                try { navigator.mediaSession.metadata = null } catch (e) {}
            }
        },
        movePlaylistItem(fromIndex, toIndex) {
            if (fromIndex < 0 || fromIndex >= this.playlist.length) return
            if (toIndex < 0 || toIndex >= this.playlist.length) return
            if (fromIndex === toIndex) return
            const item = this.playlist.splice(fromIndex, 1)[0]
            this.playlist.splice(toIndex, 0, item)
            if (this.currentIndex === fromIndex) {
                this.currentIndex = toIndex
            } else if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
                this.currentIndex--
            } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
                this.currentIndex++
            }
            this._resetShuffleState()
        },
        parseLyrics(lrc, tlrc) {
            if (!lrc) {
                this.lyrics = []
                return
            }

            // 处理本地合并保存的歌词 (带有 ---trans--- 标识)
            if (lrc.includes('---trans---')) {
                const parts = lrc.split('---trans---')
                lrc = parts[0].trim()
                tlrc = parts[1].trim()
            }

            const parse = (text) => {
                if (!text) return []
                const lines = text.split('\n')
                const result = []
                // 支持多时间标签并发、支持 [mm:ss] [mm:ss.ms] [mm:ss:ms] 
                const pattern = /\[(\d{2,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

                lines.forEach(line => {
                    const matches = [...line.matchAll(pattern)]
                    if (matches.length > 0) {
                        let textContent = line.replace(pattern, '').trim()
                        // 跳过 QQ/酷狗翻译中的 "//" 空行占位符
                        if (textContent === '//') return
                        if (textContent) {
                            // 优化：处理单行内合并的双语歌词 (例如 "Original / Translation")
                            let tContent = ''
                            // 如果一行中包含 " / " 且此时并没有单独的翻译轨道，尝试拆分
                            if (textContent.includes(' / ') && !tlrc) {
                                const parts = textContent.split(' / ')
                                textContent = parts[0].trim()
                                tContent = parts[1].trim()
                            } else if (textContent.includes('/') && !tlrc && !textContent.startsWith('/') && !textContent.endsWith('//')) {
                                // 兼容没有空格的 /，但排除 "//" 占位符
                                const parts = textContent.split('/')
                                textContent = parts[0].trim()
                                tContent = parts[1].trim()
                            }

                            matches.forEach(m => {
                                const min = parseInt(m[1])
                                const sec = parseInt(m[2])
                                const msPart = m[3] || '0'
                                let ms = 0
                                if (msPart.length === 3) ms = parseInt(msPart) / 1000
                                else if (msPart.length === 2) ms = parseInt(msPart) / 100
                                else ms = parseInt(msPart) / 10

                                result.push({
                                    time: min * 60 + sec + ms,
                                    text: textContent,
                                    ttext: tContent // 保存内置翻译
                                })
                            })
                        }
                    }
                })
                return result.sort((a, b) => a.time - b.time)
            }

            const mainLrc = parse(lrc)
            const transLrc = parse(tlrc)

            this.lyrics = mainLrc.map(line => {
                // 如果 line 本身已经通过拆分获取了 ttext，优先使用
                if (line.ttext) return line

                // 模糊匹配翻译行 (允许 0.5 秒误差)
                const translation = transLrc.find(t => Math.abs(t.time - line.time) < 0.5)
                return {
                    ...line,
                    ttext: translation ? translation.text : ''
                }
            })
        },
        /**
         * 解析逐词歌词 (yrc 格式)
         * 格式: [lineStart,lineDuration](wordStart,wordDurationCentiseconds,0)text...
         * wordDuration 单位是厘秒 (0.01s) 根据文档
         * 但实际 API 返回的似乎是毫秒，这里按毫秒处理
         */
        parseYrcLyrics(yrcRaw, ytlrcRaw) {
            if (!yrcRaw) {
                this.yrcLyrics = null
                return
            }

            const lines = yrcRaw.split('\n')
            const result = []

            // 解析 ytlrc 翻译歌词（标准 LRC 时间戳格式）
            const transMap = new Map()
            if (ytlrcRaw) {
                const tLines = ytlrcRaw.split('\n')
                const tPattern = /\[(\d{2,3}):(\d{2})(?:[.:](\d{1,3}))?\]/
                tLines.forEach(tl => {
                    const m = tl.match(tPattern)
                    if (m) {
                        const min = parseInt(m[1])
                        const sec = parseInt(m[2])
                        const msPart = m[3] || '0'
                        let ms = 0
                        if (msPart.length === 3) ms = parseInt(msPart) / 1000
                        else if (msPart.length === 2) ms = parseInt(msPart) / 100
                        else ms = parseInt(msPart) / 10
                        const timeMs = Math.round((min * 60 + sec + ms) * 1000)
                        const text = tl.replace(tPattern, '').trim()
                        if (text) transMap.set(timeMs, text)
                    }
                })
            }

            lines.forEach(line => {
                // 跳过 JSON 元数据行
                if (line.trim().startsWith('{')) return
                if (!line.trim()) return

                // 匹配行头: [lineStart,lineDuration]
                const lineHeaderMatch = line.match(/^\s*\[(\d+),(\d+)\]/)
                if (!lineHeaderMatch) return

                const lineStartMs = parseInt(lineHeaderMatch[1])
                const lineDurationMs = parseInt(lineHeaderMatch[2])

                // 提取所有逐字: (wordStart,wordDuration,flag)text
                // 参考 LDDC yrc.py 的 _WORD_SPLIT_PATTERN：用负向预查保证 text 可包含 '(' 等字符，
                // 只要不构成下一个时间戳 (\d+,\d+,\d+) 即可（如 "(Jay)" 的左括号）
                const wordPattern = /\((\d+),(\d+),(\d+)\)((?:(?!\(\d+,\d+,\d+\)).)*)/g
                const words = []
                let m
                while ((m = wordPattern.exec(line)) !== null) {
                    const wordStartMs = parseInt(m[1])
                    const wordDurationMs = parseInt(m[2]) // API 实际返回毫秒
                    const text = m[4]
                    if (text) {
                        words.push({
                            startTime: wordStartMs, // 毫秒
                            duration: wordDurationMs, // 毫秒
                            text: text
                        })
                    }
                }

                if (words.length > 0) {
                    // 查找翻译（允许 500ms 误差匹配）
                    let ttext = ''
                    for (const [tMs, tText] of transMap) {
                        if (Math.abs(tMs - lineStartMs) < 500) {
                            ttext = tText
                            break
                        }
                    }

                    result.push({
                        time: lineStartMs / 1000, // 转为秒，兼容现有的 currentLyricIndex
                        startTime: lineStartMs,
                        duration: lineDurationMs,
                        words: words,
                        text: words.map(w => w.text).join(''), // fallback 纯文本
                        ttext: ttext
                    })
                }
            })

            this.yrcLyrics = result.length > 0 ? result : null
        },
        /**
         * 解析本地逐字 LRC 格式
         * 格式: [mm:ss.xxx]字[mm:ss.xxx]字...
         * 返回 { yrc, lrc } 或 null（如果不是逐字格式）
         */
        parseWordByWordLyrics(rawText) {
            if (!rawText) return null

            const lines = rawText.split('\n')
            const yrcResult = []
            const lrcResult = []
            let wordLineCount = 0
            let validLineCount = 0

            const timePattern = /\[(\d{2,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

            lines.forEach(line => {
                const matches = [...line.matchAll(timePattern)]
                if (matches.length === 0) return

                const fullText = line.replace(timePattern, '').trim()
                if (!fullText) return

                validLineCount++

                const parseTimeMs = (m) => {
                    const min = parseInt(m[1])
                    const sec = parseInt(m[2])
                    const msPart = m[3] || '0'
                    let ms = 0
                    if (msPart.length === 3) ms = parseInt(msPart) / 1000
                    else if (msPart.length === 2) ms = parseInt(msPart) / 100
                    else ms = parseInt(msPart) / 10
                    return Math.round((min * 60 + sec + ms) * 1000)
                }

                if (matches.length >= 2) {
                    wordLineCount++
                    const words = []

                    for (let i = 0; i < matches.length; i++) {
                        const m = matches[i]
                        const startTimeMs = parseTimeMs(m)
                        const startIndex = m.index + m[0].length
                        const endIndex = i < matches.length - 1 ? matches[i + 1].index : line.length
                        const text = line.slice(startIndex, endIndex).trim()

                        if (text) {
                            words.push({
                                startTime: startTimeMs,
                                duration: 0,
                                text
                            })
                        }
                    }

                    // 计算每个字的持续时长
                    for (let i = 0; i < words.length; i++) {
                        if (i < words.length - 1) {
                            words[i].duration = words[i + 1].startTime - words[i].startTime
                        } else {
                            // 最后一个字默认持续 500ms
                            words[i].duration = 500
                        }
                    }

                    if (words.length > 0) {
                        const lineStartMs = words[0].startTime
                        const lastWord = words[words.length - 1]
                        const lineDurationMs = lastWord.startTime + lastWord.duration - lineStartMs

                        yrcResult.push({
                            time: lineStartMs / 1000,
                            startTime: lineStartMs,
                            duration: lineDurationMs,
                            words,
                            text: fullText,
                            ttext: ''
                        })

                        lrcResult.push({
                            time: lineStartMs / 1000,
                            text: fullText,
                            ttext: ''
                        })
                    }
                } else {
                    const time = parseTimeMs(matches[0]) / 1000
                    lrcResult.push({
                        time,
                        text: fullText,
                        ttext: ''
                    })
                }
            })

            // 判定：逐字行数 >=3 且占比超过 30%
            if (wordLineCount >= 3 && wordLineCount / validLineCount > 0.3) {
                yrcResult.sort((a, b) => a.time - b.time)
                lrcResult.sort((a, b) => a.time - b.time)
                return { yrc: yrcResult, lrc: lrcResult }
            }

            return null
        },
        async playMv(id, title) {
            if (!id) return
            // Pause music if playing
            if (this.isPlaying) {
                this.audio.pause()
                this.isPlaying = false
            }

            try {
                const { getMvUrl: fetchMvUrl } = await import('../api')
                const res = await fetchMvUrl(id)
                // Handle both data.url and data.urls formats
                let url = res.data?.url
                if (!url && res.data?.urls) {
                    const keys = Object.keys(res.data.urls)
                    if (keys.length > 0) url = res.data.urls[keys[0]]
                }

                if (url) {
                    this.currentMvUrl = url
                    this.currentMvId = id
                    this.currentMvTitle = title || ''
                    this.currentMvDanmakuCid = null
                    this.showMvPlayer = true
                } else {
                    useMessageStore().warning('未获取到视频地址，由于版权或区域限制，该内容暂无法播放。')
                }
            } catch (err) {
                console.error('Play MV error:', err)
                useMessageStore().error('播放视频失败')
            }
        },
        // 直接播放指定的本地/在线视频文件（用于系统"打开方式"功能）
        playVideoFile(video) {
            if (!video || !video.url) return
            // 暂停音乐
            if (this.isPlaying && this.audio) {
                this.audio.pause()
                this.isPlaying = false
            }
            this.currentMvUrl = video.url
            this.currentMvId = null
            this.currentMvTitle = video.name || '本地视频'
            this.currentMvPlayType = 'direct'
            this.currentMvDanmakuCid = null
            this.showMvPlayer = true
        },
        // 仅播放本地 MV（mode='local'）；找不到时返回 false，不自动回退到线上
        async playLocalMv() {
            if (!this.currentSong.name) return
            // 暂停音乐
            if (this.isPlaying) {
                this.audio.pause()
                this.isPlaying = false
            }

            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
            if (bridge && bridge.findLocalMv) {
                try {
                    const mvDir = localStorage.getItem('mv_directory') || ''
                    const res = await bridge.findLocalMv({
                        songName: this.currentSong.name,
                        songPath: this.currentSong.path || '',
                        mvDir: mvDir
                    })
                    if (res && res.success) {
                        this.currentMvUrl = res.url
                        this.currentMvId = null
                        this.currentMvDanmakuCid = null
                        // 本地 MV 标题优先用文件名（去掉扩展名），否则用歌曲名
                        const fileName = res.name || res.path?.split(/[\\/]/).pop() || ''
                        this.currentMvTitle = fileName ? fileName.replace(/\.[^.]+$/, '') : this.currentSong.name
                        this.showMvPlayer = true
                        return true
                    }
                } catch (e) {
                    console.error('findLocalMv error:', e)
                }
            }
            useMessageStore().info('本地未找到匹配的MV。提示：将视频文件放在歌曲同目录下，或在歌曲目录下创建 mv 文件夹，视频文件名需与歌曲名一致；或点击"线上"用网易云 MV API 匹配')
            return false
        },
        // 线上：用网易云 MV 搜索 API 按歌名+作者匹配
        // 返回 true 表示已开始播放或弹出了选择面板
        async playOnlineMv() {
            if (!this.currentSong.name) return false
            if (this.isPlaying) {
                this.audio.pause()
                this.isPlaying = false
            }
            try {
                const { ncmMvSearch } = await import('../api')
                const res = await ncmMvSearch(this.currentSong.name)
                if (!res?.success || !res?.mvs?.length) {
                    useMessageStore().warning('网易云未搜索到该歌曲的 MV')
                    return false
                }
                // 按歌名+作者相似度排序，挑出最匹配的
                const songName = (this.currentSong.name || '').toLowerCase().trim()
                // 当前歌曲的作者可能用 / 连接多个歌手，拆分成数组用于匹配
                const artistRaw = this.currentSong.artist || this.currentSong.ar?.[0]?.name || ''
                const artistNames = artistRaw.split('/').map(s => s.toLowerCase().trim()).filter(Boolean)
                const scored = res.mvs.map(m => {
                    const n = (m.name || '').toLowerCase().trim()
                    const mvArtist = (m.artistName || '').toLowerCase().trim()
                    let score = 0
                    // 歌名匹配
                    if (n === songName) score += 3
                    else if (n.includes(songName) || songName.includes(n)) score += 2
                    else score += 1
                    // 作者匹配：检查 MV 作者是否包含当前歌曲的任意一个歌手
                    // （之前方向反了：用 m.artistName.includes(artistRaw) 导致多歌手永远匹配失败）
                    let artistMatched = false
                    if (artistNames.length && mvArtist) {
                        artistMatched = artistNames.some(a => mvArtist.includes(a) || a.includes(mvArtist))
                    }
                    if (artistMatched) score += 3  // 作者匹配权重与歌名相同，确保作者匹配的 MV 明显领先
                    if (m.playCount) score += Math.min(0.5, m.playCount / 1000000)
                    return { ...m, _score: score, _artistMatched: artistMatched }
                })
                scored.sort((a, b) => b._score - a._score)

                const best = scored[0]
                const second = scored[1]
                // 只有一个候选，或最高分作者匹配且明显领先：直接播放
                // 如果最高分作者不匹配，说明可能是同名不同人的歌，弹选择面板让用户确认
                if (scored.length === 1) {
                    await this.playMv(best.id, best.name)
                    useMessageStore().success(`正在播放线上 MV：${best.name}`, 2500)
                    return true
                }
                if (best._artistMatched && best._score > (second?._score || 0)) {
                    await this.playMv(best.id, best.name)
                    useMessageStore().success(`正在播放线上 MV：${best.name} - ${best.artistName}`, 2500)
                    return true
                }
                // 多个候选分接近 或 最高分作者不匹配：弹选择面板
                this.mvSearchCandidates = scored.slice(0, 6)
                this.showMvSearchPicker = true
                return true
            } catch (e) {
                console.error('playOnlineMv error:', e)
                useMessageStore().error('线上 MV 获取失败：' + (e.message || e))
                return false
            }
        },
        // 用户在 MV 选择面板中点击某个候选
        async playMvCandidate(mv) {
            this.showMvSearchPicker = false
            await this.playMv(mv.id, mv.name)
        },
        // 自动模式（旧调用入口）：先本地，找不到再线上
        async playMvAuto() {
            // 酷狗平台优先用酷狗 MV API
            const isKugou = this.currentSong?.platform === 'kugou' || !!this.currentSong?.hash
            if (isKugou && this.currentSong?.album_audio_id) {
                const ok = await this.playKugouMv()
                if (ok) return
            }
            const ok = await this.playLocalMv()
            if (ok) return
            await this.playOnlineMv()
        },
        // 酷狗 MV 播放：用 /kmr/audio/mv 拿 mv hash，再调 /video/url 拿播放地址
        // 返回 true 表示已开始播放
        async playKugouMv() {
            const song = this.currentSong
            if (!song?.name) return false
            const album_audio_id = song.album_audio_id || ''
            if (!album_audio_id) {
                useMessageStore().warning('该歌曲缺少 album_audio_id，无法获取酷狗 MV')
                return false
            }
            // 暂停音乐
            if (this.isPlaying) {
                this.audio.pause()
                this.isPlaying = false
            }
            try {
                // 1. /kmr/audio/mv 拿 MV 信息（含 mv hash）
                const mvRes = await kugouSongMv(album_audio_id, 'mkv,h264,h265,authors')
                const mvData = mvRes?.data?.[0] || mvRes?.data?.[album_audio_id] || mvRes?.data || {}
                // mv hash 可能在 mvhash / video_hash / hash 字段
                const mvHash = mvData?.mvhash || mvData?.video_hash || mvData?.hash || mvData?.mkv?.[0]?.hash || ''
                const mvId = mvData?.videoid || mvData?.id || ''
                if (!mvHash && !mvId) {
                    useMessageStore().warning('酷狗未找到该歌曲的 MV')
                    return false
                }
                // 2. 用 mv hash 调 /video/url 拿播放地址
                let videoUrl = ''
                if (mvHash) {
                    const urlRes = await kugouVideoUrl(mvHash)
                    const urlData = urlRes?.data || urlRes || {}
                    // url 可能是数组或字符串
                    const u = urlData?.url
                    if (Array.isArray(u) && u.length) videoUrl = u[0]
                    else if (typeof u === 'string' && u) videoUrl = u
                    else if (Array.isArray(urlData?.backupUrl) && urlData.backupUrl.length) videoUrl = urlData.backupUrl[0]
                }
                // 3. 如果有 mvId 但没拿到 url，尝试 /video/detail 拿更高清的 hash
                if (!videoUrl && mvId) {
                    const detailRes = await kugouVideoDetail(mvId)
                    const detailData = detailRes?.data?.[0] || detailRes?.data || {}
                    const higherHash = detailData?.hash || detailData?.sd_hash || detailData?.hd_hash || ''
                    if (higherHash) {
                        const urlRes2 = await kugouVideoUrl(higherHash)
                        const urlData2 = urlRes2?.data || urlRes2 || {}
                        const u2 = urlData2?.url
                        if (Array.isArray(u2) && u2.length) videoUrl = u2[0]
                        else if (typeof u2 === 'string' && u2) videoUrl = u2
                        else if (Array.isArray(urlData2?.backupUrl) && urlData2.backupUrl.length) videoUrl = urlData2.backupUrl[0]
                    }
                }
                if (!videoUrl) {
                    useMessageStore().warning('酷狗 MV 资源不可用（可能 VIP 或版权限制）')
                    return false
                }
                this.currentMvUrl = videoUrl.startsWith('http') ? videoUrl : `https:${videoUrl}`
                this.currentMvId = mvId || mvHash
                this.currentMvTitle = song.name + ' - MV'
                this.currentMvPlayType = 'kugou'
                this.currentMvDanmakuCid = null
                this.showMvPlayer = true
                return true
            } catch (e) {
                console.error('[Kugou MV] play error:', e)
                useMessageStore().error('酷狗 MV 播放失败：' + (e.message || '未知错误'))
                return false
            }
        },
        addToRecent(song) {
            if (song.platform === 'qishui') { const { url, ...metadata } = song; song = metadata }
            const index = this.recentSongs.findIndex(s => s.id === song.id)
            if (index !== -1) {
                this.recentSongs.splice(index, 1)
            }
            this.recentSongs.unshift(song)
            if (this.recentSongs.length > 100) {
                this.recentSongs.pop()
            }
            localStorage.setItem('recent_songs', JSON.stringify(this.recentSongs))
        },
        addLocalSongs(songs) {
            // 更新并合并，相同路径的歌曲以新识别的元数据为准
            const currentSongs = [...this.localSongs]
            songs.forEach(ns => {
                const index = currentSongs.findIndex(ls => ls.path === ns.path)
                if (index !== -1) {
                    currentSongs[index] = ns
                } else {
                    currentSongs.push(ns)
                }
            })
            this.localSongs = currentSongs
            localStorage.setItem('local_songs', JSON.stringify(this.localSongs))
        },
        removeLocalSong(path) {
            this.localSongs = this.localSongs.filter(s => s.path !== path)
            localStorage.setItem('local_songs', JSON.stringify(this.localSongs))
        },
        removeLocalSongs(paths) {
            this.localSongs = this.localSongs.filter(s => !paths.includes(s.path))
            localStorage.setItem('local_songs', JSON.stringify(this.localSongs))
        },
        reorderLocalSongs(fromIndex, toIndex) {
            if (fromIndex === toIndex) return
            if (fromIndex < 0 || fromIndex >= this.localSongs.length) return
            if (toIndex < 0 || toIndex >= this.localSongs.length) return
            const list = [...this.localSongs]
            const [item] = list.splice(fromIndex, 1)
            list.splice(toIndex, 0, item)
            this.localSongs = list
            localStorage.setItem('local_songs', JSON.stringify(this.localSongs))
        },
        async setQuality(q) {
            const platform = getCurrentPlatform()
            const labels = platform === 'qishui' ? QISHUI_QUALITY_LABELS : platform === 'qq' ? QQ_QUALITY_LABELS : platform === 'kugou' ? KUGOU_QUALITY_LABELS : NETEASE_QUALITY_LABELS
            if (!(q in labels)) return
            const key = platform === 'qishui' ? 'qishui_music_quality' : platform === 'qq' ? 'qq_music_quality' : platform === 'kugou' ? 'kugou_music_quality' : 'music_quality'
            this.quality = q
            localStorage.setItem(key, q)
            const song = this.currentSong
            const source = song?.platform || (song?.songmid ? 'qq' : song?.hash ? 'kugou' : 'netease')
            if (!song?.id || source !== platform || /^(local|cloud)-/.test(String(song.id))) {
                useMessageStore().success(`默认音质：${qualityLabel(q, platform)}`)
                return
            }
            const position = this.currentTime, paused = !this.isPlaying
            const result = await this.playSong(song, [], { suppressQualityPrompt: true, forceResolve: true, startPaused: paused, startPosition: position })
            if (!result || result.requestId !== this._playRequestId || this.currentSong.id !== song.id) return
            const actual = this.currentSong.streamQuality
            const message = `${paused ? '已加载' : '正在播放'}：${qualityLabel(actual, platform)}`
            if (actual === q || q === 'auto') useMessageStore().success(message)
            else useMessageStore().info(`所选音质未获授权或暂无资源，${message}`)
            return result
        },
        setPlaybackRate(rate) {
            this.playbackRate = rate
            localStorage.setItem('playback_rate', rate)
            if (this.audio) this.audio.playbackRate = rate
        },
        toggleAutoFetchLyric() {
            this.autoFetchLyric = !this.autoFetchLyric
            localStorage.setItem('auto_fetch_lyric', this.autoFetchLyric)
        },
        toggleBgMode() {
            this.bgMode = this.bgMode === 'cover' ? 'classic' : 'cover'
            localStorage.setItem('player_bg_mode', this.bgMode)
        },
        toggleLyricDisplayMode() {
            this.lyricDisplayMode = this.lyricDisplayMode === 'word' ? 'line' : 'word'
            localStorage.setItem('lyric_display_mode', this.lyricDisplayMode)
        },
        toggleDesktopLyrics() {
            this.showDesktopLyrics = !this.showDesktopLyrics
            localStorage.setItem('show_desktop_lyrics', this.showDesktopLyrics)
            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
            if (bridge && bridge.send) {
                bridge.send('toggle-desktop-lyrics', this.showDesktopLyrics)
            }
            if (this.showDesktopLyrics) {
                this.updateDesktopLyricsState()
                this._startDesktopLyricInterval()
            } else {
                this._stopDesktopLyricInterval()
            }
        },
        // 启动定时推送：主窗口最小化后 ontimeupdate + RAF 会被节流/暂停，
        // setInterval 虽也被降频但不会完全停止，
        // 配合桌面歌词窗口自身的 delta 累加可保持歌词持续滚动
        // 频率 1000ms：作为后台后备，主窗口可见时 ontimeupdate 已高频推送
        _startDesktopLyricInterval() {
            this._stopDesktopLyricInterval()
            this._desktopLyricTimer = setInterval(() => {
                if (this.showDesktopLyrics && this.isPlaying) {
                    this.updateDesktopLyricsState()
                }
            }, 1000)
        },
        _stopDesktopLyricInterval() {
            if (this._desktopLyricTimer) {
                clearInterval(this._desktopLyricTimer)
                this._desktopLyricTimer = null
            }
        },
        updateDesktopLyricsState() {
            if (!this.showDesktopLyrics) return
            // 节流：ontimeupdate 每秒触发 4-15 次，叠加其他调用方
            // 50ms 节流足够流畅（>20fps），同时避免高频 IPC 造成主线程/IPC 通道阻塞
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now())
            if (this._lastDLUpdate && now - this._lastDLUpdate < 50) {
                // 安排一次延迟刷新，确保最后一次状态不被丢失
                if (!this._dlPendingTimer) {
                    this._dlPendingTimer = setTimeout(() => {
                        this._dlPendingTimer = null
                        this._lastDLUpdate = 0
                        this.updateDesktopLyricsState()
                    }, 60)
                }
                return
            }
            this._lastDLUpdate = now
            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
            if (!bridge || !bridge.send) return

            const useLyrics = this.yrcLyrics || this.lyrics

            if (!useLyrics || useLyrics.length === 0) {
                try {
                    bridge.send('update-lyric-state', JSON.parse(JSON.stringify({
                        lyric: '茗韵时光',
                        tlyric: '',
                        prevLyric: '',
                        nextLyric: '',
                        nextTlyric: '',
                        isPlaying: this.isPlaying,
                        songName: this.currentSong.name || '',
                        artist: this.currentSong.artist || '',
                        picUrl: this.currentSong.al?.picUrl || '',
                        font: this.desktopLyricFont,
                        color: this.desktopLyricColor,
                        mode: this.desktopLyricMode,
                        opacity: this.desktopLyricOpacity,
                        words: null,
                        currentMs: this.currentTime * 1000
                    })))
                } catch (e) { /* 静默：IPC 错误不影响播放 */ }
                return
            }

            const idx = lyricIndexAt(useLyrics, this.currentTime + 0.2)

            const currentLine = idx >= 0 ? useLyrics[idx] : null
            const nextLine = idx >= 0 ? (useLyrics[idx + 1] || null) : (useLyrics[0] || null)
            const prevLine = idx > 0 ? useLyrics[idx - 1] : null

            const payload = {
                lyric: currentLine ? currentLine.text : '',
                tlyric: currentLine ? currentLine.ttext || '' : '',
                prevLyric: prevLine ? prevLine.text : '',
                nextLyric: nextLine ? nextLine.text : '',
                nextTlyric: nextLine ? nextLine.ttext || '' : '',
                isPlaying: this.isPlaying,
                songName: this.currentSong.name || '',
                artist: this.currentSong.artist || '',
                picUrl: this.currentSong.al?.picUrl || '',
                font: this.desktopLyricFont,
                color: this.desktopLyricColor,
                mode: this.desktopLyricMode,
                opacity: this.desktopLyricOpacity,
                words: currentLine?.words || null,
                currentMs: this.currentTime * 1000
            }
            try {
                bridge.send('update-lyric-state', JSON.parse(JSON.stringify(payload)))
            } catch (e) { /* 静默 */ }
        },
        setFont(font) {
            this.desktopLyricFont = font
            localStorage.setItem('desktop_lyric_font', font)
            this.updateDesktopLyricsState()
        },
        setColor(color) {
            this.desktopLyricColor = color
            localStorage.setItem('desktop_lyric_color', color)
            this.updateDesktopLyricsState()
        },
        setDesktopLyricMode(mode) {
            this.desktopLyricMode = mode
            localStorage.setItem('desktop_lyric_mode', mode)
            this.updateDesktopLyricsState()
        },
        setDesktopLyricOpacity(opacity) {
            this.desktopLyricOpacity = Math.max(0, Math.min(100, parseInt(opacity, 10) || 0))
            localStorage.setItem('desktop_lyric_opacity', String(this.desktopLyricOpacity))
            this.updateDesktopLyricsState()
        },
        async fetchAudioDevices() {
            try {
                // 先请求麦克风权限以获取带标签的设备列表
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
                    stream.getTracks().forEach(t => t.stop())
                } catch (e) {
                    // 权限被拒绝时继续，但设备标签可能为空
                }
                const devices = await navigator.mediaDevices.enumerateDevices()
                const outputDevices = devices.filter(d => d.kind === 'audiooutput' && d.deviceId)
                if (outputDevices.length > 0) {
                    this.audioDevices = outputDevices
                }
            } catch (e) {
                console.error('Enumerate devices error:', e)
            }
        },
        async setAudioDevice(deviceId) {
            console.log(`--- [Audio] 切换设备请求: ${deviceId}`)
            this.currentDeviceId = deviceId
            localStorage.setItem('audio_device_id', deviceId)
            
            // 检查是否可以立即切换
            if (!this.audio) {
                console.log('--- [Audio] 音频元素不存在，将在下次播放时应用')
                return
            }
            if (!this.ctx?.setSinkId && !this.audio.setSinkId) {
                console.warn('--- [Audio] 浏览器不支持 setSinkId')
                return
            }
            
            // 如果当前没有播放内容，只保存设置，等下次播放时应用
            if (!this._hasAudioSource()) {
                console.log('--- [Audio] 当前无播放内容，设备设置已保存')
                return
            }
            
            // 立即应用设备切换
            try {
                await this._applyAudioDevice()
                console.log(`--- [Audio] 设备切换完成`)
            } catch (e) {
                console.error('--- [Audio] 设备切换失败:', e)
            }
        },
        createEqFilters() {
            if (!this.ctx) return
            this.eqFilters.forEach(f => { try { f.disconnect() } catch (e) {} })
            this.eqFilters = this.eqBands.map(band => {
                const filter = this.ctx.createBiquadFilter()
                filter.type = 'peaking'
                filter.frequency.value = band.freq
                filter.Q.value = 1.0
                filter.gain.value = band.gain
                return filter
            })
        },
        applyEq() {
            if (!this.eqFilters.length) {
                this.createEqFilters()
            }
            this.eqFilters.forEach((filter, i) => {
                if (this.eqBands[i]) {
                    filter.gain.value = this.eqBands[i].gain
                }
            })
        },
        toggleEq() {
            this.eqEnabled = !this.eqEnabled
            try { localStorage.setItem('eq_enabled', this.eqEnabled) } catch (e) {}
            if (!this.ctx || !this.eqDryGain || !this.eqWetGain) {
                // 音频图尚未初始化，状态已记录，重建时会自动应用
                return
            }

            // 通过并联的干湿声 Gain 节点切换 EQ，避免反复 disconnect/connect 导致链路失效
            const now = this.ctx.currentTime
            const ramp = 0.03
            if (this.eqEnabled) {
                this.eqDryGain.gain.setValueAtTime(this.eqDryGain.gain.value, now)
                this.eqDryGain.gain.linearRampToValueAtTime(0, now + ramp)
                this.eqWetGain.gain.setValueAtTime(this.eqWetGain.gain.value, now)
                this.eqWetGain.gain.linearRampToValueAtTime(1, now + ramp)
            } else {
                this.eqDryGain.gain.setValueAtTime(this.eqDryGain.gain.value, now)
                this.eqDryGain.gain.linearRampToValueAtTime(1, now + ramp)
                this.eqWetGain.gain.setValueAtTime(this.eqWetGain.gain.value, now)
                this.eqWetGain.gain.linearRampToValueAtTime(0, now + ramp)
            }
        },
        setEqPreset(preset) {
            this.eqPreset = preset
            const gains = this.eqPresets[preset]
            if (gains) {
                this.eqBands = this.eqBands.map((band, i) => ({
                    ...band,
                    gain: gains[i] || 0
                }))
            }
            if (this.eqEnabled) {
                this.applyEq()
            }
        },
        updateEqBand(index, gain) {
            if (index >= 0 && index < this.eqBands.length) {
                this.eqBands[index].gain = gain
                this.eqPreset = 'default'
                if (this.eqFilters[index]) {
                    this.eqFilters[index].gain.value = gain
                }
            }
        },

        _trackFxNode(node) {
            this.fxNodes.push(node)
            return node
        },
        _makeReverbBuffer(seconds, decay) {
            const key = `${seconds}-${decay}`
            if (this.fxIrCache[key]) return this.fxIrCache[key]
            const rate = this.ctx.sampleRate
            const length = Math.max(1, Math.floor(rate * seconds))
            const buffer = this.ctx.createBuffer(2, length, rate)
            for (let ch = 0; ch < 2; ch++) {
                const data = buffer.getChannelData(ch)
                for (let i = 0; i < length; i++) {
                    const t = i / length
                    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * 0.7
                }
            }
            this.fxIrCache[key] = buffer
            return buffer
        },
        _createSoundEffectStage(stage, input) {
            const ctx = this.ctx
            if (stage.type === 'eq10') {
                const freqs = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
                let out = input
                stage.gains.forEach((gain, i) => {
                    const filter = this._trackFxNode(ctx.createBiquadFilter())
                    filter.type = 'peaking'
                    filter.frequency.value = freqs[i]
                    filter.Q.value = 1.0
                    filter.gain.value = gain
                    out.connect(filter)
                    out = filter
                })
                return out
            }
            if (stage.type === 'compress') {
                const comp = this._trackFxNode(ctx.createDynamicsCompressor())
                comp.threshold.value = stage.threshold ?? -18
                comp.ratio.value = stage.ratio ?? 4
                comp.knee.value = 6
                comp.attack.value = 0.004
                comp.release.value = 0.18
                input.connect(comp)
                return comp
            }
            if (stage.type === 'widen') {
                const splitter = this._trackFxNode(ctx.createChannelSplitter(2))
                const merger = this._trackFxNode(ctx.createChannelMerger(2))
                const delayL = this._trackFxNode(ctx.createDelay(0.1))
                const delayR = this._trackFxNode(ctx.createDelay(0.1))
                const gainL = this._trackFxNode(ctx.createGain())
                const gainR = this._trackFxNode(ctx.createGain())
                delayL.delayTime.value = stage.delay || 0.012
                delayR.delayTime.value = stage.delay || 0.012
                gainL.gain.value = stage.amount ?? 0.45
                gainR.gain.value = stage.amount ?? 0.45
                input.connect(splitter)
                splitter.connect(merger, 0, 0)
                splitter.connect(merger, 1, 1)
                splitter.connect(delayL, 0)
                delayL.connect(gainL)
                gainL.connect(merger, 0, 1)
                splitter.connect(delayR, 1)
                delayR.connect(gainR)
                gainR.connect(merger, 0, 0)
                return merger
            }
            if (stage.type === 'rotate') {
                const panner = this._trackFxNode(ctx.createStereoPanner())
                const lfo = this._trackFxNode(ctx.createOscillator())
                const depth = this._trackFxNode(ctx.createGain())
                lfo.frequency.value = stage.rate || 0.3
                depth.gain.value = stage.depth ?? 0.95
                lfo.connect(depth)
                depth.connect(panner.pan)
                lfo.start()
                this.fxLfo = lfo
                input.connect(panner)
                return panner
            }
            if (stage.type === 'reverb') {
                const convolver = this._trackFxNode(ctx.createConvolver())
                const level = this._trackFxNode(ctx.createGain())
                convolver.normalize = true
                convolver.buffer = this._makeReverbBuffer(stage.seconds || 1.2, stage.decay || 2.5)
                level.gain.value = stage.level ?? 0.7
                input.connect(convolver)
                convolver.connect(level)
                return level
            }
            const filter = this._trackFxNode(ctx.createBiquadFilter())
            filter.type = stage.type === 'peak' ? 'peaking' : stage.type
            filter.frequency.value = stage.freq || 1000
            if (stage.gain !== undefined) filter.gain.value = stage.gain
            if (stage.q !== undefined) filter.Q.value = stage.q
            input.connect(filter)
            return filter
        },
        applySoundEffect() {
            if (!this.ctx || !this.fxInput || !this.fxWetGain) return
            if (this.fxFirstNode) {
                try { this.fxInput.disconnect(this.fxFirstNode) } catch (e) {}
            }
            this.fxNodes.forEach(node => { try { node.disconnect() } catch (e) {} })
            this.fxNodes = []
            this.fxFirstNode = null
            if (this.fxLfo) {
                try { this.fxLfo.stop() } catch (e) {}
                this.fxLfo = null
            }

            const def = SOUND_EFFECTS[this.soundEffect] || SOUND_EFFECTS.none
            const now = this.ctx.currentTime
            if (!def.stages || !def.stages.length) {
                this.fxDryGain.gain.setValueAtTime(1, now)
                this.fxWetGain.gain.setValueAtTime(0, now)
                return
            }

            const chainInput = this._trackFxNode(this.ctx.createGain())
            this.fxInput.connect(chainInput)
            this.fxFirstNode = chainInput
            let out = chainInput
            def.stages.forEach(stage => { out = this._createSoundEffectStage(stage, out) })
            out.connect(this.fxWetGain)
            this.fxMakeup.gain.setValueAtTime(def.makeup || 2, now)
            this.fxDryGain.gain.setValueAtTime(0, now)
            this.fxWetGain.gain.setValueAtTime(1, now)
        },
        setSoundEffect(key) {
            if (!SOUND_EFFECTS[key]) key = 'none'
            this.soundEffect = key
            try { localStorage.setItem('sound_effect', key) } catch (e) {}
            this.applySoundEffect()
        },

        // ========== QQ 平台扩展 actions ==========

        // QQ 单曲详情补全：用 qqSongInfo 拉取完整信息（picUrl、专辑、时长等）
        // 用于 SongDetail 等需要完整元数据的场景
        async fetchQQSongDetail(songmid) {
            if (!songmid) return null
            try {
                const res = await qqSongInfo(songmid)
                const data = res?.data || res
                const song = data?.songInfo || data?.info || data?.data || data
                if (song) {
                    return normalizeQQSong(song)
                }
                return null
            } catch (e) {
                console.error('[QQ] fetchQQSongDetail error:', e)
                return null
            }
        },

        // QQ 批量歌曲信息补全：用于歌单/专辑/排行榜批量获取真实播放信息
        // songs: [{ songmid }] 或 [songmid]；返回补全后的 song 对象数组
        async fetchQQBatchSongInfo(songs) {
            if (!Array.isArray(songs) || !songs.length) return []
            const mids = songs.map(s => (typeof s === 'string' ? s : (s.songmid || s.id))).filter(Boolean)
            if (!mids.length) return []
            try {
                const res = await qqBatchSongInfo(mids)
                const data = res?.data || res
                const list = data?.songList || data?.list || data?.songs || data?.info || []
                if (Array.isArray(list) && list.length) {
                    return list.map(normalizeQQSong).filter(Boolean)
                }
                return []
            } catch (e) {
                console.error('[QQ] fetchQQBatchSongInfo error:', e)
                return []
            }
        },

        // QQ 下载：通过 qqDownload 拉取高品质 URL，再调用主进程 download-song 落盘
        // 优先尝试 320 高品质，失败回退 128 标准
        // 必须传 cookie，否则 QQ 服务器返回空 URL
        async downloadQQSong(song) {
            if (!song || !(song.songmid || song.id)) {
                useMessageStore().error('无效的 QQ 歌曲，无法下载')
                return { success: false, error: 'invalid song' }
            }
            const songmid = song.songmid || song.id
            // 从 qqUserStore 获取 cookie
            const { useQQUserStore } = await import('./qq-user')
            const qqUserStore = useQQUserStore()
            const cookie = qqUserStore.cookie || ''
            // 本地收藏歌曲已有 url 时直接复用
            let url = song.url
            let lastError = ''
            if (!url) {
                const tryQualities = QQ_QUALITY_FALLBACK[this.quality] || ['128', '320']
                for (const q of tryQualities) {
                    try {
                        const res = await qqDownload(songmid, q, cookie)
                        const data = res?.data || res
                        // 真实返回结构：{ data: { playUrl: { [songmid]: { url, error } } } }
                        const playUrlEntry = data?.playUrl?.[songmid] || data?.playUrl?.[String(songmid)] || {}
                        const playUrl = playUrlEntry?.url || data?.url || data?.midurlinfo?.[0]?.purl
                        if (playUrl && typeof playUrl === 'string') {
                            url = playUrl.startsWith('http') ? playUrl : `https:${playUrl}`
                            useMessageStore().info(`正在下载 QQ 音乐（${qualityLabel(q)}）...`)
                            break
                        }
                        if (playUrlEntry?.error) lastError = playUrlEntry.error
                    } catch (e) {
                        console.error('[QQ] download quality', q, 'error:', e)
                    }
                }
            }
            if (!url) {
                if (!cookie) {
                    useMessageStore().error(`下载失败：[${song.name || songmid}] 请先登录 QQ 音乐账号`)
                } else {
                    useMessageStore().error(`下载失败：[${song.name || songmid}] ${lastError || '由于版权或 VIP 限制，QQ 音乐资源不可用'}`)
                }
                return { success: false, error: 'no url' }
            }
            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
            if (!bridge || !bridge.invoke) {
                useMessageStore().error('下载失败：IPC 桥不可用')
                return { success: false, error: 'no bridge' }
            }
            try {
                const res = await bridge.invoke('download-song', {
                    url,
                    name: song.name || '未知歌曲',
                    artist: song.artist || (song.ar ? song.ar.map(a => a.name).join('/') : ''),
                    picUrl: song.picUrl || song.al?.picUrl || ''
                })
                if (res && res.success) {
                    useMessageStore().success('QQ 音乐下载并保存成功！')
                } else if (res && !res.canceled) {
                    useMessageStore().error(`下载失败：${res.error || '未知错误'}`)
                }
                return res || { success: false }
            } catch (err) {
                console.error('[QQ] download error:', err)
                useMessageStore().error('下载任务开启失败：' + (err.message || '网络或环境异常'))
                return { success: false, error: err.message }
            }
        },

        // 酷狗下载：原生链路按平台偏好请求并核对实际授权音质，旧环境保留兼容流程
        // 然后调用主进程 download-song 落盘（与 QQ/网易云使用同一通道）
        async downloadKugouSong(song) {
            if (!song || !(song.hash || song.id)) {
                useMessageStore().error('无效的酷狗歌曲，无法下载')
                return { success: false, error: 'invalid song' }
            }
            const hash = song.hash || song.id
            const album_audio_id = song.album_audio_id || ''
            const album_id = song.album_id || ''

            if (kugouNativeBridge()?.invoke) {
                try {
                    const preference=localStorage.getItem('kugou_music_quality')||'128'
                    const result=await resolveKugouPlayback(q=>kugouDirect('/song/url',{hash,quality:q,album_id,album_audio_id}),KUGOU_QUALITY_FALLBACK[preference]||['128'])
                    if(result.data.is_trial)throw Error('当前账号仅取得试听授权，请在酷狗官方客户端确认下载权限')
                    useMessageStore().info(`正在下载酷狗音乐（${qualityLabel(result.data.quality,'kugou')}）…`)
                    const response=await kugouNativeBridge().invoke('download-song',{url:result.data.url,name:song.name||'未知歌曲',artist:song.artist||song.ar?.map(a=>a.name).join('/')||'',picUrl:song.picUrl||song.al?.picUrl||''})
                    if(response?.success)useMessageStore().success('酷狗音乐下载并保存成功！')
                    else if(!response?.canceled)useMessageStore().error(response?.error||'下载失败，请重试')
                    return response||{success:false}
                } catch(error) {
                    useMessageStore().error(`下载失败：${error.message}`)
                    return {success:false,error:error.message}
                }
            }

            // 0. 优先复用当前播放 URL（避免重复请求被限流/URL 过期）
            // 播放时获取的 URL 有时效性，下载同一首歌时直接复用
            if (this.currentSong?.hash === hash && this.audio?.src && this.audio.src.startsWith('http')) {
                console.log('[Kugou Download] 复用当前播放 URL:', this.audio.src.substring(0, 60) + '...')
                const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
                if (bridge && bridge.invoke) {
                    useMessageStore().info(`正在下载酷狗音乐（${qualityLabel(this.quality)}）...`)
                    try {
                        const res = await bridge.invoke('download-song', {
                            url: this.audio.src,
                            name: song.name || '未知歌曲',
                            artist: song.artist || (song.ar ? song.ar.map(a => a.name).join('/') : ''),
                            picUrl: song.picUrl || song.al?.picUrl || ''
                        })
                        if (res && res.success) {
                            useMessageStore().success('酷狗音乐下载并保存成功！')
                        } else if (res && !res.canceled) {
                            useMessageStore().error(`下载失败：${res.error || '未知错误'}`)
                        }
                        return res || { success: false }
                    } catch (err) {
                        console.error('[Kugou Download] 复用播放URL失败，回退正常流程:', err.message)
                    }
                }
            }

            // 1. 旧版逐档请求优先（新版 /song/url/new 有音频加密无法解码）
            let url = ''
            let qualityUsed = this.quality
            const fallbackList = KUGOU_QUALITY_FALLBACK[this.quality] || ['128', '320']
            console.log(`[Kugou Download] 开始下载: name=${song.name}, hash=${hash}, 当前音质=${this.quality}, 回退链=[${fallbackList.join(',')}]`)
            // /song/url 响应中 url 是数组（不是字符串），backupUrl 是备用数组
            const pickKugouDlUrl = (data) => {
                if (!data) return ''
                const u = data.url
                if (Array.isArray(u) && u.length) return u[0] || ''
                if (typeof u === 'string' && u) return u
                if (Array.isArray(data.backupUrl) && data.backupUrl.length) return data.backupUrl[0] || ''
                if (Array.isArray(data.urls) && data.urls[0]?.url) return data.urls[0].url
                return ''
            }
            for (const q of fallbackList) {
                try {
                    const oldRes = await kugouSongUrl(hash, q, album_id, album_audio_id)
                    const data = oldRes?.data || oldRes
                    console.log(`[Kugou Download] /song/url quality=${q} errcode=${data?.errcode}, url_exists=${!!pickKugouDlUrl(data)}`)
                    // 检查是否需要验证（dfid 缺失）
                    if (data?.errcode === 20028 || data?.error?.includes('需要验证')) {
                        continue
                    }
                    const u = pickKugouDlUrl(data)
                    if (u) {
                        url = u.startsWith('http') ? u : `https:${u}`
                        qualityUsed = q
                        break
                    }
                } catch (e) { /* continue */ }
            }

            // 2. 旧版全部失败，尝试新版兜底（可能加密无法解码，仅作最后尝试）
            if (!url) {
                try {
                    const newRes = await kugouSongUrlNew(hash, album_audio_id)
                    const data = newRes?.data || newRes
                    const entry = data?.[hash] || data?.info?.[hash] || data
                    const urls = entry?.urls || entry?.qualities || []
                    for (const q of fallbackList) {
                        const found = urls.find(u => (u.quality === q || u.hash_quality === q) && u.url)
                        if (found?.url) { url = found.url; qualityUsed = q; break }
                    }
                } catch (e) {
                    console.warn('[Kugou Download] new url fallback failed:', e.message)
                }
            }

            if (!url) {
                useMessageStore().error(`下载失败：[${song.name || hash}] 酷狗资源不可用（可能 VIP 或版权限制）`)
                return { success: false, error: 'no url' }
            }

            useMessageStore().info(`正在下载酷狗音乐（${qualityLabel(qualityUsed)}）...`)

            const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler
            if (!bridge || !bridge.invoke) {
                useMessageStore().error('下载失败：IPC 桥不可用')
                return { success: false, error: 'no bridge' }
            }
            try {
                const res = await bridge.invoke('download-song', {
                    url,
                    name: song.name || '未知歌曲',
                    artist: song.artist || (song.ar ? song.ar.map(a => a.name).join('/') : ''),
                    picUrl: song.picUrl || song.al?.picUrl || ''
                })
                if (res && res.success) {
                    useMessageStore().success('酷狗音乐下载并保存成功！')
                } else if (res && !res.canceled) {
                    useMessageStore().error(`下载失败：${res.error || '未知错误'}`)
                }
                return res || { success: false }
            } catch (err) {
                console.error('[Kugou] download error:', err)
                useMessageStore().error('下载任务开启失败：' + (err.message || '网络或环境异常'))
                return { success: false, error: err.message }
            }
        }
    }
})
