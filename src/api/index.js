import axios from 'axios'
import { NETEASE_DIRECT_ROUTES } from './netease-direct'

// ========== 平台配置 ==========
// 平台切换：网易云（默认）/ QQ 音乐
// 切换后写入 localStorage: 'current_platform'
// 三个平台均通过 Electron IPC 调用内置官方客户端；axios 仅保留为前端兼容的请求外壳。
export const PLATFORMS = {
    netease: {
        key: 'netease',
        label: '网易云音乐',
        themeColor: '#EC4141',
        icon: 'cloud'
    },
    qq: {
        key: 'qq',
        label: 'QQ 音乐',
        themeColor: '#31C27C',
        icon: 'qq'
    },
    qishui: { key: 'qishui', label: '汽水音乐', themeColor: '#257D72', icon: 'qishui' },
    kugou: {
        key: 'kugou',
        label: '酷狗概念版',
        themeColor: '#2CA2F5',
        icon: 'kugou'
    }
}

export const getCurrentPlatform = () => localStorage.getItem('current_platform') || 'netease'
export const setCurrentPlatform = (key) => localStorage.setItem('current_platform', key)
export const isQQPlatform = () => getCurrentPlatform() === 'qq'
export const isNeteasePlatform = () => getCurrentPlatform() === 'netease'
export const isKugouPlatform = () => getCurrentPlatform() === 'kugou'

// 网易云请求统一走 Electron 内置官方客户端。保留线路键只是为了兼容旧设置界面。
export const API_LINES = [{ key: 'main', label: '官方客户端', url: 'netease://official' }]


function getCurrentApiBaseUrl() {
    const savedKey = localStorage.getItem('api_line')
    if (savedKey) {
        const found = API_LINES.find(l => l.key === savedKey)
        if (found) return found.url
    }
    return API_LINES[0].url
}

const request = axios.create({
    baseURL: getCurrentApiBaseUrl(),
    timeout: 30000,
    withCredentials: true
})

// 运行时切换 API 线路（无需刷新页面，立即生效）
export function switchApiLine(lineKey) {
    const line = API_LINES.find(l => l.key === lineKey)
    if (!line) return false
    localStorage.setItem('api_line', lineKey)
    request.defaults.baseURL = line.url
    return true
}

// Request interceptor to add cookie
request.interceptors.request.use(
    async config => {
        const routeURL = new URL(config.url, 'https://music.163.com')
        const bridge = window.__ELECTRON_BRIDGE__ || window.bridge || window.ipcHandler || window.ipcRenderer
        // The main line now uses independently verified native contracts for
        // listed operations. Failure is surfaced; credentials are not retried
        // against an unrelated online API service.
        if (bridge?.invoke && NETEASE_DIRECT_ROUTES.has(routeURL.pathname)) {
            const params = { ...Object.fromEntries(routeURL.searchParams), ...(config.params || {}) }
            const cookie = params.cookie ?? localStorage.getItem('music_cookie') ?? ''
            delete params.cookie
            config.adapter = async cfg => ({ data: await bridge.invoke('netease:request', { route: routeURL.pathname, params, cookie }),
                status: 200, statusText: 'OK', headers: {}, config: cfg })
            return config
        }
        throw new Error(`网易云接口 ${routeURL.pathname} 尚未迁移到官方客户端`)
    },
    error => Promise.reject(error)
)

// Response interceptor
request.interceptors.response.use(
    response => {
        // 网易云 API 有时会双层嵌套 data，或者是直接在 root
        const data = response.data
        if (data && data.data && data.code === undefined) {
            return data.data
        }
        return data
    },
    error => {
        // 如果后端返回了错误但依然有 body (比如 400 提示验证码已发送)
        if (error.response && error.response.data) {
            return error.response.data
        }
        console.error('API Error:', error)
        return Promise.reject(error)
    }
)

// API Methods
export const getBanner = () => request.get('/banner?type=0')
export const getPersonalizedPlaylist = (limit = 10) => request.get(`/personalized?limit=${limit}`)
export const getNewSongs = (limit = 12) => request.get(`/personalized/newsong?limit=${limit}`)
export const getSongUrl = (id, level = 'standard', immerseType = '') => {
    let url = `/song/url/v1?id=${id}&level=${level}`
    // 沉浸环绕声(level=sky)需额外指定 immerseType：c51(默认) / aac
    if (level === 'sky' && immerseType) {
        url += `&immerseType=${immerseType}`
    }
    return request.get(url)
}
export const getSongDetail = (ids) => request.get(`/song/detail?ids=${ids}`)
export const getLyric = (id) => request.get(`/lyric?id=${id}`)
export const getNewLyric = (id) => request.get(`/lyric/new?id=${id}`)
export const getPlaylistDetail = (id) => request.get(`/playlist/detail?id=${id}`)
export const getMvAll = (area = '全部', limit = 10) => request.get(`/mv/all?area=${area}&limit=${limit}`)
export const cloudSearch = (keywords, type = 1, limit = 30, offset = 0) => request.get('/cloudsearch', { params: { keywords, type, limit, offset } })
export const getUserPlaylist = (uid) => request.get(`/user/playlist?uid=${uid}`)
export const getTopPlaylist = (cat = '全部', limit = 10) => request.get(`/top/playlist?cat=${cat}&limit=${limit}`)
export const getToplist = () => request.get('/toplist')
export const getTopArtists = (limit = 30) => request.get(`/top/artists?limit=${limit}`)
export const getTopSongs = (type = 0) => request.get(`/top/song?type=${type}`)
export const getHotDjRadios = (limit = 30, offset = 0, cateId = 0) => request.get('/djradio/hot', { params: { limit, offset, cateId } })
export const getDjRadioCategories = () => request.get('/dj/catelist')
export const getDjRadioPrograms = (radioId, limit = 30, offset = 0) => request.get('/dj/program/byradio', { params: { rid: radioId, limit, offset, asc: false } })
export const getMvUrl = (id) => request.get(`/mv/url?id=${id}`)
export const getCommentMusic = (id, limit = 20, offset = 0) => request.get(`/comment/music?id=${id}&limit=${limit}&offset=${offset}`)
export const getUserDetail = (uid) => request.get(`/user/detail?uid=${uid}`)
export const getCommentPlaylist = (id, limit = 20, offset = 0) => request.get(`/comment/playlist?id=${id}&limit=${limit}&offset=${offset}`)
export const getAlbum = (id) => request.get(`/album?id=${id}`)

// 评论：新版评论接口（支持完整分页 / 排序 / 游标）
// type: 0歌曲 1mv 2歌单 3专辑 4电台节目 5视频 6动态 7电台
// sortType: 1推荐 2热度 3时间；sortType=3 且非首页时需传 cursor（上一条 time）
export const getCommentNew = (params) => {
    const { id, type = 0, pageNo = 1, pageSize = 20, sortType = 3, cursor = '' } = params
    let url = `/comment/new?id=${id}&type=${type}&pageNo=${pageNo}&pageSize=${pageSize}&sortType=${sortType}`
    if (cursor) url += `&cursor=${cursor}`
    return request.get(url)
}
// 评论点赞：t=1 点赞，t=0 取消
export const likeComment = (id, cid, t, type = 0) =>
    request.get(`/comment/like?id=${id}&cid=${cid}&t=${t}&type=${type}`)
// 发送/回复/删除评论：t=1 发送, t=2 回复, t=0 删除
export const sendComment = (params) => {
    const { t, type = 0, id, content, commentId, threadId } = params
    const query = { t, type, timestamp: Date.now() }
    if (threadId) query.threadId = threadId
    else query.id = id
    if (t === 2 || t === 0) query.commentId = commentId
    if (t === 1 || t === 2) query.content = content
    return request.get('/comment', { params: query })
}

// ---------- 网易云官方云盘 ----------
// 云盘列表（limit/offset 分页，返回数据无 url，需再调 /song/url/v1 获取）
// 注意：此接口返回 {code, count, data, hasMore}，不能被响应拦截器拆包，需原样返回
export const getUserCloud = (limit = 30, offset = 0) =>
    request.get(`/user/cloud?limit=${limit}&offset=${offset}&timestamp=${Date.now()}`)
// 云盘数据详情
export const getUserCloudDetail = (id) =>
    request.get(`/user/cloud/detail?id=${id}`)
// 云盘歌曲删除
export const deleteUserCloud = (id) =>
    request.get(`/user/cloud/del?id=${id}&timestamp=${Date.now()}`)
// 云盘歌曲信息匹配纠正（asid=0 取消匹配，保持文件原信息；asid=歌曲ID 匹配指定网易云歌曲）
export const matchCloud = (uid, sid, asid) =>
    request.get(`/cloud/match?uid=${uid}&sid=${sid}&asid=${asid}&timestamp=${Date.now()}`)
// 获取云盘歌词
export const getCloudLyric = (uid, sid) =>
    request.get(`/cloud/lyric/get?uid=${uid}&sid=${sid}`)

// Playlist operations
export const playlistUpdate = (data) => request.get(`/playlist/update?name=${data.name}&desc=${data.desc || ''}&id=${data.id || ''}`)
export const playlistSubscribe = (id, t = 1) => request.get(`/playlist/subscribe?t=${t}&id=${id}`) // t=1: sub, t=2: unsub
export const playlistTracks = (op, pid, tracks) => request.get('/playlist/tracks', { params: { op, pid, tracks, timestamp: Date.now() } }) // op=add/del
export const playlistCreate = (name) => request.post('/playlist/create', null, { params: { name, timestamp: Date.now() } })
export const playlistDelete = (id) => request.get(`/playlist/delete?id=${id}`)
export const playlistCoverUpdate = async (id, imgFile) => request.get('/playlist/cover/update', {
    params: { id, imgFile: { name: imgFile.name, type: imgFile.type, bytes: Array.from(new Uint8Array(await imgFile.arrayBuffer())) } }
})

// Login methods
export const loginCellphone = (data) => request.get('/login/cellphone', { params: { ...data, timestamp: Date.now() } })
export const loginEmail = (data) => request.get('/login', { params: { ...data, timestamp: Date.now() } })
export const getQrKey = () => request.get(`/login/qr/key?timestamp=${Date.now()}`)
export const createQrCode = (key) => request.get(`/login/qr/create?key=${key}&qrimg=true&timestamp=${Date.now()}`)
export const checkQrStatus = (key) => request.get(`/login/qr/check?key=${key}&timestamp=${Date.now()}`)
export const sentCaptcha = (phone) => request.get(`/captcha/sent?phone=${phone}`)
export const verifyCaptcha = (phone, captcha) => request.get(`/captcha/verify?phone=${phone}&captcha=${captcha}`)

// ---------- 动漫模块（通过 Electron IPC 调用主进程） ----------
const animeBridge = () => (window.bridge || window.__ELECTRON_BRIDGE__)
export const animeSources = () => animeBridge().invoke('anime:sources')
export const animeHome = (source, opts = {}) => animeBridge().invoke('anime:home', { source, ...opts })
export const animeSearch = (source, keyword, opts = {}) => animeBridge().invoke('anime:search', { source, keyword, ...opts })
export const animeDetail = (source, id) => animeBridge().invoke('anime:detail', { source, id })
export const animeParsePlayUrl = (source, episodeUrl, scheme = 1) => animeBridge().invoke('anime:parse-playurl', { source, episodeUrl, scheme })
export const animeMetaSearch = (title) => animeBridge().invoke('anime:meta:search', { title })
export const animeMetaRelated = (bgmId) => animeBridge().invoke('anime:meta:related', { bgmId })
export const animeRuleSources = () => animeBridge().invoke('anime:rule-sources')
export const animeRuleSave = (rule) => animeBridge().invoke('anime:rule-save', rule)
export const animeRuleDelete = (id) => animeBridge().invoke('anime:rule-delete', id)
export const animeRuleSearch = (source, keyword) => animeBridge().invoke('anime:rule-search', { source, keyword })
export const animeRuleDetail = (source, id) => animeBridge().invoke('anime:rule-detail', { source, id })
export const animeRulePlay = (source, episodeUrl) => animeBridge().invoke('anime:rule-play', { source, episodeUrl })
export const animeRuleImport = (input) => animeBridge().invoke('anime:rule-import', { input })
export const animeRuleCatalog = (refresh = false) => animeBridge().invoke('anime:rule-catalog', { refresh })
export const animeRuleRestore = () => animeBridge().invoke('anime:rule-restore')
export const animeRuleHealth = (source) => animeBridge().invoke('anime:rule-health', { source })
export const animeLatency = (urls) => animeBridge().invoke('anime:latency', { urls })
export const animeRuleInstall = (name) => animeBridge().invoke('anime:rule-install', { name })
export const animeRuleVerify = (source) => animeBridge().invoke('anime:rule-verify', { source })
export const animeRuleCancel = () => animeBridge().invoke('anime:rule-cancel')
export const animeSourceDiscovery = (kind, keyword = '', offset = 0, refresh = false) => animeBridge().invoke('anime:source-discovery', { kind, keyword, offset, refresh })

// ---------- B站视频专区（独立模块，通过 Electron IPC 调用主进程） ----------
export const biliVideoHome = (params = {}) => animeBridge().invoke('bilibili:video-home', params)
export const biliVideoSearch = (params) => animeBridge().invoke('bilibili:video-search', params)
export const biliLivePlayurl = (roomId) => animeBridge().invoke('bilibili:live-playurl', { roomId })
export const biliVideoDetail = (bvid) => animeBridge().invoke('bilibili:video-detail', { bvid })
export const biliVideoPlayurl = (params) => animeBridge().invoke('bilibili:video-playurl', params)
export const biliVideoSeasonDetail = (params) => animeBridge().invoke('bilibili:video-season-detail', params)
export const biliVideoPgcPlayurl = (params) => animeBridge().invoke('bilibili:video-pgc-playurl', params)
export const biliVideoLike = (bvid, like = 1) => animeBridge().invoke('bilibili:video-like', { bvid, like })
export const biliVideoCoin = (bvid, multiply = 1, selectLike = 0, aid = 0, upid = 0) => animeBridge().invoke('bilibili:video-coin', { bvid, multiply, selectLike, aid, upid })
export const biliVideoFav = (aid, cancel = false) => animeBridge().invoke('bilibili:video-fav', { aid, cancel })
export const biliVideoComments = (aid, page = 1, upMid = 0) => animeBridge().invoke('bilibili:video-comments', { aid, page, upMid })
export const biliVideoCommentReplies = (aid, rpid, pn = 1, upMid = 0) => animeBridge().invoke('bilibili:video-comment-replies', { aid, rpid, pn, upMid })
export const biliVideoInteract = (aid, bvid = '') => animeBridge().invoke('bilibili:video-interact', { aid, bvid })
export const biliVideoUserSpace = (mid, page = 1) => animeBridge().invoke('bilibili:user-space', { mid, page })
export const biliVideoUserSeasons = (mid, pageNum = 1, pageSize = 10) => animeBridge().invoke('bilibili:video-user-seasons', { mid, pageNum, pageSize })
export const biliVideoSeasonArchives = (mid, seasonId, pageNum = 1) => animeBridge().invoke('bilibili:video-season-archives', { mid, seasonId, pageNum })
export const biliGetWebCookie = () => animeBridge().invoke('bili:get-web-cookie')
export const biliSetWebCookie = (cookie) => animeBridge().invoke('bili:set-web-cookie', cookie)
export const biliGetTvToken = () => animeBridge().invoke('bili:get-tv-token')
export const biliSetTvToken = (token) => animeBridge().invoke('bili:set-tv-token', token)

// ---------- 电影模块（通过 Electron IPC 调用主进程） ----------
export const movieSources = () => animeBridge().invoke('movie:sources')
export const movieHome = (source) => animeBridge().invoke('movie:home', { source })
export const movieSearch = (source, keyword) => animeBridge().invoke('movie:search', { source, keyword })
export const movieDetail = (source, id) => animeBridge().invoke('movie:detail', { source, id })
export const movieParsePlayUrl = (source, episodeUrl) => animeBridge().invoke('movie:parse-playurl', { source, episodeUrl })

// ---------- 视频下载 / MV 搜索（通过 Electron IPC） ----------
export const downloadVideo = (params) => animeBridge().downloadVideo(params)
export const cancelVideoDownload = (downloadId) => animeBridge().cancelVideoDownload(downloadId)
export const parseVideoUrl = (url) => animeBridge().parseVideoUrl(url)
// B站解析接口模式（web | tv，TV 为无水印接口）
export const getBiliApiMode = () => animeBridge().getBiliApiMode()
export const setBiliApiMode = (mode) => animeBridge().setBiliApiMode(mode)
// B站登录（二维码扫码，获取 Cookie 提升画质）
export const biliLoginQr = () => animeBridge().biliLoginQr()
export const biliLoginCheck = (qrcodeKey) => animeBridge().biliLoginCheck(qrcodeKey)
export const biliLoginStatus = () => animeBridge().biliLoginStatus()
export const biliLogout = () => animeBridge().biliLogout()
// B站 TV 端登录（云视听小电视 access_key，解锁 TV 接口高画质）
export const biliTvLoginQr = () => animeBridge().biliTvLoginQr()
export const biliTvLoginCheck = (params) => animeBridge().biliTvLoginCheck(params)
export const biliTvLoginStatus = () => animeBridge().biliTvLoginStatus()
export const biliTvLogout = () => animeBridge().biliTvLogout()
// 动漫专区 B站番剧/电影取流（TV 接口 DASH 音视频分离）
export const biliAnimePlayurl = (params) => animeBridge().biliAnimePlayurl(params)
// 动漫专区 B站弹幕（滚动/顶部/底部）
export const biliAnimeDanmaku = (params) => animeBridge().biliAnimeDanmaku(params)
// YouTube 登录（官方网页登录，捕获 Cookie 供 yt-dlp 使用）
export const youtubeLoginOpen = () => animeBridge().youtubeLoginOpen()
export const youtubeLoginClose = () => animeBridge().youtubeLoginClose()
export const youtubeLoginStatus = () => animeBridge().youtubeLoginStatus()
export const youtubeLogout = () => animeBridge().youtubeLogout()
export const onYoutubeLoginDone = (cb) => animeBridge().onYoutubeLoginDone(cb)
export const biliLiveRoom = () => animeBridge().biliLiveRoom()
export const biliLiveAreas = () => animeBridge().biliLiveAreas()
export const biliLiveStart = (params) => animeBridge().biliLiveStart(params)
export const biliLiveUpdate = (params) => animeBridge().biliLiveUpdate(params)
export const biliLiveStop = (params) => animeBridge().biliLiveStop(params)
// B站管理（收藏夹 / 空间 / 稿件）
export const biliFavList = () => animeBridge().biliFavList()
export const biliFavContent = (params) => animeBridge().biliFavContent(params)
export const biliFavSeason = (params) => animeBridge().biliFavSeason(params)
export const biliSpaceInfo = () => animeBridge().biliSpaceInfo()
export const biliArchives = (params) => animeBridge().biliArchives(params)
// 下载目录设置（统一下载目录，所有下载共用：音乐/视频/MV/自定义下载等）
export const downloadDefaultDir = () => animeBridge().downloadDefaultDir()
export const downloadCheckDir = (dir) => animeBridge().downloadCheckDir(dir)
export const downloadPickDir = () => animeBridge().downloadPickDir()
export const downloadGetDir = () => animeBridge().downloadGetDir()
export const downloadSaveDir = (dir) => animeBridge().downloadSaveDir(dir)
// ---------- 智慧教育教材（国家中小学智慧教育平台，通过 Electron IPC） ----------
export const smartEduCatalog = () => animeBridge().smartEduCatalog()
export const smartEduDetail = (contentId) => animeBridge().smartEduDetail(contentId)
export const smartEduPreview = (contentId) => animeBridge().smartEduPreview(contentId)
export const smartEduAudios = (contentId) => animeBridge().smartEduAudios(contentId)
export const smartEduDownloadPdf = (contentId, title) => animeBridge().smartEduDownloadPdf(contentId, title)
export const smartEduDownloadAudio = (url, title) => animeBridge().smartEduDownloadAudio(url, title)
export const smartEduProbeAudio = (url) => animeBridge().smartEduProbeAudio(url)
export const smartEduFetchImage = (url) => animeBridge().smartEduFetchImage(url)
export const smartEduLoginOpen = () => animeBridge().smartEduLoginOpen()
export const smartEduLoginStatus = () => animeBridge().smartEduLoginStatus()
export const smartEduLoginManual = (raw) => animeBridge().smartEduLoginManual(raw)
export const smartEduTestToken = () => animeBridge().smartEduTestToken()
export const smartEduLogout = () => animeBridge().smartEduLogout()
export const onSmartEduLoginDone = (cb) => animeBridge().onSmartEduLoginDone(cb)
// ---------- 桂师云教辅资源（www.guishiyun.com） ----------
export const guishiyunCatalog = (force) => animeBridge().guishiyunCatalog(force)
export const guishiyunStats = (ids) => animeBridge().guishiyunStats(ids)
export const guishiyunFiles = (bookId, bookName) => animeBridge().guishiyunFiles(bookId, bookName)
export const guishiyunExam = () => animeBridge().guishiyunExam()
export const guishiyunEbook = (bookId, bookName) => animeBridge().guishiyunEbook(bookId, bookName)
export const guishiyunEbookIds = (ids) => animeBridge().guishiyunEbookIds(ids)
export const guishiyunDownload = (payload) => animeBridge().guishiyunDownload(payload)
export const guishiyunDownloadBatch = (items) => animeBridge().guishiyunDownloadBatch(items)
export const guishiyunOpenUrl = (url) => animeBridge().guishiyunOpenUrl(url)
export const guishiyunLoginOpen = () => animeBridge().guishiyunLoginOpen()
export const guishiyunLoginStatus = () => animeBridge().guishiyunLoginStatus()
export const guishiyunLoginManual = (raw) => animeBridge().guishiyunLoginManual(raw)
export const guishiyunLogout = () => animeBridge().guishiyunLogout()
export const onGuishiyunLoginDone = (cb) => animeBridge().onGuishiyunLoginDone(cb)
// 音乐命名格式（下载音乐命名 + 本地音乐识别）
export const getMusicNaming = () => animeBridge().getMusicNaming()
export const saveMusicNaming = (d) => animeBridge().saveMusicNaming(d)
export const onVideoDownloadProgress = (cb) => animeBridge().onVideoDownloadProgress(cb)
export const onVideoDownloadStarted = (cb) => animeBridge().onVideoDownloadStarted(cb)
export const onVideoDownloadDone = (cb) => animeBridge().onVideoDownloadDone(cb)
export const onVideoDownloadError = (cb) => animeBridge().onVideoDownloadError(cb)

// ---------- 统一下载管理器（新） ----------
// category: 'music' | 'movie' | 'anime' | 'mv' | 'video'
export const downloadStart = (params) => animeBridge().downloadStart(params)
export const downloadProbeName = (url, headers) => animeBridge().invoke('download:probe-name', { url, headers })
export const downloadPause = (downloadId) => animeBridge().downloadPause(downloadId)
export const downloadResume = (downloadId) => animeBridge().downloadResume(downloadId)
export const onDownloadPaused = (cb) => animeBridge().onDownloadPaused(cb)
export const downloadCancel = (downloadId) => animeBridge().downloadCancel(downloadId)
export const downloadList = () => animeBridge().downloadList()
export const downloadRemove = (downloadId) => animeBridge().downloadRemove(downloadId)
export const downloadClear = (status) => animeBridge().downloadClear(status)
export const downloadRetry = (downloadId) => animeBridge().downloadRetry(downloadId)
export const onDownloadStarted = (cb) => animeBridge().onDownloadStarted(cb)
export const onDownloadProgress = (cb) => animeBridge().onDownloadProgress(cb)
export const onDownloadDone = (cb) => animeBridge().onDownloadDone(cb)
export const onDownloadError = (cb) => animeBridge().onDownloadError(cb)

// 网易云 MV 搜索（按歌名匹配，返回 [{id, name, artistName, duration, cover, playCount}]）
export const ncmMvSearch = (keyword) => animeBridge().ncmMvSearch(keyword)

// 音乐加密格式解锁（网易云/QQ/酷狗 -> 原生格式还原）
export const unlockScanDir = (dir) => animeBridge().unlockScanDir(dir)
export const unlockConvertFile = (filePath) => animeBridge().unlockConvertFile(filePath)
export const unlockOpenFiles = () => animeBridge().unlockOpenFiles()
export const unlockParseInfo = (paths) => animeBridge().unlockParseInfo(paths)

export default request
