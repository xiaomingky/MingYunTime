import { createRouter, createWebHashHistory } from 'vue-router'
const Discovery = () => import('../views/Discovery.vue')
const PlaylistDetail = () => import('../views/PlaylistDetail.vue')
const Video = () => import('../views/Video.vue')
const Search = () => import('../views/Search.vue')
const LocalMusic = () => import('../views/LocalMusic.vue')
const RecentPlay = () => import('../views/RecentPlay.vue')
const LocalVideo = () => import('../views/LocalVideo.vue')
const AlbumDetail = () => import('../views/AlbumDetail.vue')
const Downloads = () => import('../views/Downloads.vue')
const NetEaseCloud = () => import('../views/NetEaseCloud.vue')
const Settings = () => import('../views/Settings.vue')

// QQ 音乐模块（懒加载，与网易云路由隔离）
const QQDiscovery = () => import('../views/qq/Discovery.vue')
const QQSearch = () => import('../views/qq/Search.vue')
const QQPlaylistDetail = () => import('../views/qq/PlaylistDetail.vue')
const QQSingerDetail = () => import('../views/qq/SingerDetail.vue')
const QQAlbumDetail = () => import('../views/qq/AlbumDetail.vue')
const QQLiked = () => import('../views/qq/Liked.vue')
const QQSingerList = () => import('../views/qq/SingerList.vue')
const QQPlaylistCategory = () => import('../views/qq/PlaylistCategory.vue')

// 酷狗概念版模块（懒加载，与网易云/QQ 路由隔离）
const KugouDiscovery = () => import('../views/kugou/Discovery.vue')
const KugouSearch = () => import('../views/kugou/Search.vue')
const KugouPlaylistDetail = () => import('../views/kugou/PlaylistDetail.vue')
const KugouSingerDetail = () => import('../views/kugou/SingerDetail.vue')
const KugouAlbumDetail = () => import('../views/kugou/AlbumDetail.vue')
const KugouLiked = () => import('../views/kugou/Liked.vue')
const KugouSingerList = () => import('../views/kugou/SingerList.vue')
const KugouPlaylistCategory = () => import('../views/kugou/PlaylistCategory.vue')

// 动漫模块（懒加载，减小首屏 bundle）
const Anime = () => import('../views/Anime.vue')
const AnimeDetail = () => import('../views/AnimeDetail.vue')
const AnimeSource = () => import('../views/AnimeSource.vue')

// 电影模块（懒加载）
const Movie = () => import('../views/Movie.vue')
const MovieDetail = () => import('../views/MovieDetail.vue')

// B站视频专区（懒加载，独立于影视区）
const BilibiliVideo = () => import('../views/BilibiliVideo.vue')
const BilibiliVideoDetail = () => import('../views/BilibiliVideoDetail.vue')
const BiliUserSpace = () => import('../views/BiliUserSpace.vue')

// 智慧教育教材专区（国家中小学智慧教育平台，懒加载）
const SmartEduTextbook = () => import('../views/SmartEduTextbook.vue')

const QishuiMusic = () => import('../views/qishui/Music.vue')
const routes = [
    { path: '/library', name: 'PlaylistLibrary', component: () => import('../views/PlaylistLibrary.vue'), meta: { libraryPlatform: 'netease' } },
    { path: '/qq/library', name: 'QQPlaylistLibrary', component: () => import('../views/PlaylistLibrary.vue'), meta: { libraryPlatform: 'qq' } },
    { path: '/kugou/library', name: 'KugouPlaylistLibrary', component: () => import('../views/PlaylistLibrary.vue'), meta: { libraryPlatform: 'kugou' } },
    { path: '/qishui', name: 'QishuiDiscovery', component: QishuiMusic, meta: { qishuiMode: 'discover' } },
    { path: '/qishui/search', name: 'QishuiSearch', component: QishuiMusic, meta: { qishuiMode: 'search' } },
    { path: '/qishui/playlist/:id', name: 'QishuiPlaylist', component: QishuiMusic, meta: { qishuiMode: 'playlist' } },
    { path: '/qishui/album/:id', name: 'QishuiAlbum', component: QishuiMusic, meta: { qishuiMode: 'album' } },
    { path: '/qishui/artist/:id', name: 'QishuiArtist', component: QishuiMusic, meta: { qishuiMode: 'artist' } },
    { path: '/qishui/user/:id', name: 'QishuiUser', component: QishuiMusic, meta: { qishuiMode: 'user' } },
    { path: '/qishui/recent', name: 'QishuiRecent', component: QishuiMusic, meta: { qishuiMode: 'recent' } },
    { path: '/qishui/library', name: 'QishuiLibrary', component: QishuiMusic, meta: { qishuiMode: 'library' } },
    { path: '/entertainment', name: 'Esports', component: () => import('../views/Esports.vue') },
    { path: '/entertainment/:game/match/:matchId', name: 'EsportsMatch', component: () => import('../views/EsportsMatch.vue') },
    { path: '/entertainment/:game/event/:eventId', name: 'EsportsEvent', component: () => import('../views/EsportsEvent.vue') },
    { path: '/entertainment/:game/team/:teamId', name: 'EsportsTeam', component: () => import('../views/EsportsTeam.vue') },
    { path: '/entertainment/:game/player/:playerId', name: 'EsportsPlayer', component: () => import('../views/EsportsPlayer.vue') },
    // ========== 网易云平台路由（默认） ==========
    {
        path: '/',
        name: 'Discovery',
        component: Discovery
    },
    {
        path: '/playlist/:id',
        name: 'PlaylistDetail',
        component: PlaylistDetail
    },
    {
        path: '/video',
        name: 'Video',
        component: Video
    },
    {
        path: '/search',
        name: 'Search',
        component: Search
    },
    {
        path: '/local',
        name: 'LocalMusic',
        component: LocalMusic
    },
    {
        path: '/recent',
        name: 'RecentPlay',
        component: RecentPlay
    },
    {
        path: '/local-video',
        name: 'LocalVideo',
        component: LocalVideo
    },
    {
        path: '/album/:id',
        name: 'AlbumDetail',
        component: AlbumDetail
    },
    {
        path: '/desktop-lyrics',
        name: 'DesktopLyrics',
        component: () => import('../views/DesktopLyrics.vue')
    },
    {
        path: '/netease-cloud',
        name: 'NetEaseCloud',
        component: NetEaseCloud
    },
    {
        path: '/downloads',
        name: 'Downloads',
        component: Downloads
    },
    {
        path: '/settings',
        name: 'Settings',
        component: Settings
    },
    // 动漫模块
    {
        path: '/anime',
        name: 'Anime',
        component: Anime
    },
    {
        path: '/anime-source',
        name: 'AnimeSource',
        component: AnimeSource
    },
    {
        path: '/anime/:source/:id',
        name: 'AnimeDetail',
        component: AnimeDetail
    },
    // 电影模块
    {
        path: '/movie',
        name: 'Movie',
        component: Movie
    },
    {
        path: '/movie/:source/:id',
        name: 'MovieDetail',
        component: MovieDetail
    },
    // B站视频专区（独立模块，仿B站官方）
    {
        path: '/bilibili',
        name: 'BilibiliVideo',
        component: BilibiliVideo
    },
    {
        path: '/bilibili/feed',
        name: 'BilibiliFeed',
        component: () => import('../views/BilibiliFeed.vue')
    },
    {
        path: '/bilibili/:bvid',
        name: 'BilibiliVideoDetail',
        component: BilibiliVideoDetail
    },
    {
        // PGC（番剧/电影）季详情：搜索结果点击番剧/电影卡片进入
        path: '/bilibili/season/:seasonId',
        name: 'BilibiliSeasonDetail',
        component: BilibiliVideoDetail
    },
    {
        // UP 主主页：点击作者/头像进入
        path: '/bilibili/user/:mid',
        name: 'BiliUserSpace',
        component: BiliUserSpace
    },
    {
        // 直播间：搜索/主页等点击直播卡片进入
        path: '/bilibili/live/:roomId',
        name: 'BiliLiveView',
        component: () => import('../views/BiliLiveView.vue')
    },
    // 智慧教育教材专区（国家中小学智慧教育平台）
    {
        path: '/smart-edu',
        name: 'SmartEduTextbook',
        component: SmartEduTextbook
    },

    // ========== QQ 音乐平台路由（独立路径前缀 /qq/） ==========
    {
        path: '/qq',
        name: 'QQDiscovery',
        component: QQDiscovery
    },
    {
        path: '/qq/search',
        name: 'QQSearch',
        component: QQSearch
    },
    {
        path: '/qq/playlist/:id',
        name: 'QQPlaylistDetail',
        component: QQPlaylistDetail
    },
    { path: '/qq/rank/:id', name: 'QQRankDetail', component: QQPlaylistDetail, meta: { qqRank: true } },
    {
        path: '/qq/singer/:id',
        name: 'QQSingerDetail',
        component: QQSingerDetail
    },
    {
        path: '/qq/album/:id',
        name: 'QQAlbumDetail',
        component: QQAlbumDetail
    },
    {
        path: '/qq/liked',
        name: 'QQLiked',
        component: QQLiked
    },
    {
        path: '/qq/singers',
        name: 'QQSingerList',
        component: QQSingerList
    },
    {
        path: '/qq/categories',
        name: 'QQPlaylistCategory',
        component: QQPlaylistCategory
    },

    // ========== 酷狗概念版平台路由（独立路径前缀 /kugou/） ==========
    {
        path: '/kugou',
        name: 'KugouDiscovery',
        component: KugouDiscovery
    },
    {
        path: '/kugou/search',
        name: 'KugouSearch',
        component: KugouSearch
    },
    {
        path: '/kugou/playlist/:id',
        name: 'KugouPlaylistDetail',
        component: KugouPlaylistDetail
    },
    {
        path: '/kugou/singer/:id',
        name: 'KugouSingerDetail',
        component: KugouSingerDetail
    },
    {
        path: '/kugou/album/:id',
        name: 'KugouAlbumDetail',
        component: KugouAlbumDetail
    },
    {
        path: '/kugou/liked',
        name: 'KugouLiked',
        component: KugouLiked
    },
    {
        path: '/kugou/singers',
        name: 'KugouSingerList',
        component: KugouSingerList
    },
    {
        path: '/kugou/categories',
        name: 'KugouPlaylistCategory',
        component: KugouPlaylistCategory
    }
]

const router = createRouter({
    history: createWebHashHistory(),
    routes
})

router.beforeEach((to, from, next) => {
    // 平台路由守卫:根据当前平台重定向首页（三平台互斥）
    // QQ/酷狗 平台访问 / → 跳转到对应平台首页
    // 网易云平台访问 /qq 或 /kugou → 跳回 /
    // QQ 平台访问 /kugou → 跳 /qq;酷狗平台访问 /qq → 跳 /kugou
    const platform = localStorage.getItem('current_platform') || 'netease'
    const homes = { netease: '/', qq: '/qq', kugou: '/kugou', qishui: '/qishui' }
    if (to.path === '/' && homes[platform] && homes[platform] !== '/') return next(homes[platform])
    if (['/qq', '/kugou', '/qishui'].includes(to.path) && to.path !== homes[platform]) return next(homes[platform] || '/')

    next()
})

export default router
