import axios from 'axios'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// Perfect World esports data centre. The /apg/eventcenter endpoints require an
// HMAC signature, and the public gateway (gwapi) serves match comments.
const HOST = 'https://esports.wanmei.com'
const GATEWAY = 'https://gwapi.pwesports.cn'
const SECRET = '828a59393861babc4a27e23f87fc77ab8dc9347dc6550c5e7e51e9b1af2de812'
const APP_HEADERS = {
    Origin: 'https://data.wanmei.com',
    Referer: 'https://data.wanmei.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    Accept: 'application/json'
}
const MAPS = {
    1: { en: 'cache', zh: '死城之谜' },
    2: { en: 'dust2', zh: '炙热沙城Ⅱ' },
    3: { en: 'mirage', zh: '荒漠迷城' },
    4: { en: 'inferno', zh: '炼狱小镇' },
    5: { en: 'nuke', zh: '核子危机' },
    6: { en: 'train', zh: '列车停放站' },
    7: { en: 'overpass', zh: '死亡游乐园' },
    8: { en: 'vertigo', zh: '殒命大厦' },
    14: { en: 'ancient', zh: '远古遗迹' },
    15: { en: 'anubis', zh: '阿努比斯' }
}
const MAP_IMAGE = name => `https://www.csgo.com.cn/images/maps/jianying/map_${name}.jpg`
const LIVE_PLATFORMS = {
    1: { name: '斗鱼直播', platform: 'douyu', url: roomId => `https://www.douyu.com/${roomId}` },
    2: { name: '虎牙直播', platform: 'huya', url: roomId => `https://www.huya.com/${roomId}` },
    3: { name: '哔哩哔哩直播', platform: 'bilibili', url: roomId => `https://live.bilibili.com/${roomId}` },
    4: { name: '抖音直播', platform: 'douyin', url: roomId => `https://live.douyin.com/${roomId}` },
    5: { name: '快手直播', platform: 'kuaishou', url: roomId => `https://live.kuaishou.com/u/${roomId}` }
}
const BUILTIN_STREAMERS = [
    { name: 'DANK1NG', streamer: 'DANK1NG', platform: 'huya', room_id: '10188', url: 'https://www.huya.com/10188', builtin: true },
    { name: 'CSBOY', streamer: 'CSBOY', platform: 'huya', room_id: '123321', url: 'https://www.huya.com/123321', builtin: true },
    { name: 'QUQU', streamer: 'QUQU', platform: 'douyu', room_id: '178432', url: 'https://www.douyu.com/178432', builtin: true },
    { name: 'ADVENT259', streamer: 'ADVENT259', platform: 'bilibili', room_id: '1883358196', url: 'https://live.bilibili.com/1883358196', builtin: true },
    { name: '玩机器6657', streamer: '玩机器', platform: 'douyu', room_id: '6657', url: 'https://www.douyu.com/6657', builtin: true }
]
const STREAMER_NAMES = {
    'douyu:6979222': '玩机器',
    'douyu:178432': 'QUQU',
    'huya:123321': 'CSBOY',
    'bilibili:1883358196': 'ADVENT259'
}
const PLAYER_METRICS = {
    Rating: 'rating', 'K/D': 'kd', '地图数': 'map_count', '爆头率': 'head_shot_rate',
    '击杀/回合': 'kpr', '死亡/回合': 'dpr', KAST: 'kast', ADR: 'adr',
    '总击杀': 'kill', '总死亡': 'death', '总助攻': 'assist', 胜率: 'win_rate',
    '首杀/回合': 'fk_pr', 'AWP击杀/回合': 'awp_kpr'
}
const TEAM_METRICS = {
    Rating: 'rating', 'K/D': 'kd', '地图数': 'map_count', '手枪局胜率': 'pistol_rate',
    '先胜5回合率': 'first5_rate', '爆头率': 'head_shot_rate', '场均击杀': 'kill',
    '场均死亡': 'death', '场均助攻': 'assist', '总击杀': 'kill_total',
    '总死亡': 'death_total', '总助攻': 'assist_total', 胜率: 'win_rate'
}
const ROLE_LABELS = {
    firepower: '火力', entrying: '突破', opening: '首杀', clutching: '残局',
    sniping: '狙击', utility: '道具', trading: '补枪'
}
const cache = new Map()
const pending = new Map()

const integer = (value, fallback, max = 100) => Math.min(max, Math.max(1, Number(value) || fallback))
const identifier = value => {
    const text = String(value || '')
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(text)) throw new Error('无效的赛事编号')
    return text
}
const pad = value => String(value).padStart(2, '0')
function stamp(value, withTime = true) {
    const parsed = new Date(Number(value) || String(value || '').replace(' ', 'T'))
    if (Number.isNaN(parsed.getTime())) return ''
    const day = `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`
    return withTime ? `${day} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}` : day
}
const dayOf = (offset = 0) => {
    const value = new Date()
    value.setDate(value.getDate() + offset)
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}
// Perfect World status: 2 = scheduled, 1 = live, 3 = finished.
const stateOf = status => Number(status) === 3 ? '2' : Number(status) === 1 ? '1' : '0'

const encodeValue = value => encodeURIComponent(String(value))
    .replace(/%20/g, '+')
    .replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase())

function signature(params) {
    const timestamp = Math.floor(Date.now() / 1000).toString()
    const nonce = crypto.randomBytes(16).toString('hex')
    const all = { ...params, timestamp, nonce }
    const canonical = Object.keys(all).sort()
        .flatMap(key => (Array.isArray(all[key]) ? all[key] : [all[key]])
            .map(String).sort()
            .map(value => `${encodeValue(key)}=${encodeValue(value)}`))
        .join('&')
    return {
        'X-Timestamp': timestamp,
        'X-Nonce': nonce,
        'X-Signature': crypto.createHmac('sha256', SECRET).update(canonical).digest('hex')
    }
}

async function cached(key, ttl, task) {
    const hit = cache.get(key)
    if (hit && hit.until > Date.now()) return hit.data
    if (pending.has(key)) return pending.get(key)
    const request = task().then(data => {
        if (ttl) {
            if (cache.size >= 160) cache.delete(cache.keys().next().value)
            cache.set(key, { data, until: Date.now() + ttl })
        }
        return data
    }).finally(() => pending.delete(key))
    pending.set(key, request)
    return request
}

async function api(path, params = {}, ttl = 30000) {
    const key = `${path}?${JSON.stringify(params)}`
    return cached(key, ttl, async () => {
        const query = new URLSearchParams(Object.entries(params).map(([name, value]) => [name, String(value)])).toString()
        const response = await axios.get(`${HOST}/apg/eventcenter/csgo/${path}?${query}`, {
            headers: { ...APP_HEADERS, ...signature(Object.fromEntries(Object.entries(params).map(([name, value]) => [name, String(value)]))) },
            timeout: 15000,
            maxContentLength: 8 * 1024 * 1024
        })
        const body = response.data
        if (body?.code !== 0 && body?.code !== 1) throw new Error(body?.message || '完美赛事数据暂时不可用')
        return body.result
    })
}

async function gateway(path, params = {}, ttl = 30000) {
    const key = `${path}?${JSON.stringify(params)}`
    return cached(key, ttl, async () => {
        const query = new URLSearchParams(Object.entries(params).map(([name, value]) => [name, String(value)])).toString()
        const response = await axios.get(`${GATEWAY}${path}?${query}`, {
            headers: {
                ...APP_HEADERS,
                'X-Requested-With': 'XMLHttpRequest',
                platform: 'pc_web'
            },
            timeout: 12000,
            maxContentLength: 4 * 1024 * 1024
        })
        const body = response.data
        if (body?.code !== 0) throw new Error(body?.message || '完美社区内容暂时不可用')
        return body.result
    })
}

function teamInfo(team) {
    if (!team) return {}
    return {
        id: String(team.teamId ?? team.id ?? ''),
        disp_name: team.name || '',
        name: team.name || '',
        logo: team.logoBlack || team.logoWhite || team.logo || '',
        rank: team.rank ?? '',
        v_rank: team.vrsRank || ''
    }
}
function eventInfo(event) {
    if (!event) return {}
    return {
        id: String(event.eventId ?? event.id ?? ''),
        tt_id: String(event.eventId ?? event.id ?? ''),
        disp_name: event.nameZh || event.name || '',
        name_zh: event.nameZh || '',
        logo: event.logo || '',
        cover: event.thumbnail || event.background || ''
    }
}
function matchInfo(row) {
    const event = row.csgoEventDTO || {}
    return {
        id: String(row.matchId || row.id || ''),
        format: String(row.bo || '').replace(/^bo/i, ''),
        plan_ts: row.startTime ? String(Math.round(Number(row.startTime) / 1000)) : '',
        round_name: row.stageName || '',
        tt_stage_desc: row.stageName || '',
        t1_info: teamInfo(row.team1DTO),
        t2_info: teamInfo(row.team2DTO),
        tt_info: eventInfo(event),
        live_cfg_list: [],
        high_lights_cfg_list: []
    }
}
function matchRow(row) {
    const info = matchInfo(row)
    return {
        mc_info: info,
        tt_info: info.tt_info,
        global_state: {
            status: stateOf(row.status),
            t1_score: row.score1 ?? '',
            t2_score: row.score2 ?? ''
        }
    }
}
function mapMeta(mapId, name) {
    const known = MAPS[Number(mapId)]
    const nameEn = known?.en || String(name || '').trim().toLowerCase()
    return {
        en: nameEn,
        zh: known?.zh || (name ? String(name) : nameEn) || '未知地图',
        image: nameEn ? MAP_IMAGE(nameEn) : ''
    }
}
function playerStats(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => {
        const player = row.playerDTO || {}
        const kills = Number(row.kills) || 0
        const deaths = Number(row.deaths) || 0
        return {
            id: String(row.playerId || player.playerId || ''),
            name: player.name || '',
            logo: player.image || '',
            portrait: player.image || '',
            country_logo: player.countryImage || '',
            kill: kills || '',
            death: deaths || '',
            assist: row.assists ?? '',
            kd: deaths ? (kills / deaths).toFixed(2) : '',
            kd_diff: row.kddiff ?? '',
            rating: row.rating ?? '',
            adr: row.adr ?? '',
            kast: row.kast ?? '',
            kpr: row.kpr ?? '',
            dpr: row.dpr ?? '',
            swing: row.swing ?? '',
            fk: row.openingKills ?? '',
            fd: row.openingDeaths ?? '',
            fkdiff: row.fkdiff ?? ''
        }
    })
}
function sideStats(row, side) {
    if (!row) return {}
    const suffix = side === 'ct' ? 'CTSiceDTOList' : side === 't' ? 'CSiceDTOList' : 'DTOList'
    const name = side === 'ct' ? '_ct' : side === 't' ? '_t' : ''
    return {
        [`t1_player_stats${name}`]: playerStats(row[`team1PlayerStats${suffix}`]),
        [`t2_player_stats${name}`]: playerStats(row[`team2PlayerStats${suffix}`])
    }
}
function prStats(row) {
    const all = { ...sideStats(row, 'all'), ...sideStats(row, 'ct'), ...sideStats(row, 't') }
    const result = {}
    for (const [key, value] of Object.entries(all)) result[key.replace('player_stats', 'pr_stats')] = value
    return result
}
function bpTeamSide(item, match) {
    const id = String(item?.teamId ?? '')
    const ids = team => [team?.teamId, team?.id, team?.namiId].filter(value => value !== null && value !== undefined).map(String)
    if (ids(match.team1DTO).includes(id) || String(item?.teamId) === String(match.namiTeam1Id)) return 't1'
    if (ids(match.team2DTO).includes(id) || String(item?.teamId) === String(match.namiTeam2Id)) return 't2'
    return ''
}
function bpItems(match) {
    return (Array.isArray(match.mapBPDTOS) ? match.mapBPDTOS : []).map(item => {
        const side = bpTeamSide(item, match)
        // Perfect World encodes 1 = ban, 2 = pick, 3 = left over.
        const action = Number(item.type) === 1 ? 'ban' : Number(item.type) === 2 ? 'pick' : 'left'
        const meta = mapMeta(item.mapId, item.mapName)
        return {
            map_name: meta.zh,
            map_name_en: meta.en,
            map_icon: item.mapUrl || meta.image,
            map_logo: item.mapUrl || meta.image,
            team_side: side,
            team_name: item.teamName || '',
            team_logo: item.teamLogo || '',
            bp_type: action === 'left' ? 'left' : `${side}_${action}`
        }
    })
}
function boutsState(match) {
    const bp = new Map((Array.isArray(match.mapBPDTOS) ? match.mapBPDTOS : []).map(item => [Number(item.mapId), item]))
    const perMap = new Map()
    for (const row of match.statsDTOList || []) {
        const name = String(row.mapDTO?.nameEn || '').toLowerCase()
        if (name && name !== 'all') perMap.set(name, row)
    }
    const finished = stateOf(match.status) === '2'
    const rows = [...(Array.isArray(match.singleMatchDataDTOS) ? match.singleMatchDataDTOS : [])]
        .sort((a, b) => Number(a.boxNum) - Number(b.boxNum))
    const bouts = []
    for (const row of rows) {
        const meta = mapMeta(row.mapId, bp.get(Number(row.mapId))?.mapName)
        const scores = String(row.scores || '').trim()
        const statsRow = perMap.get(meta.en)
        const statsScore1 = Number(statsRow?.score1)
        const statsScore2 = Number(statsRow?.score2)
        const hasStatsScore = Boolean(statsRow) && Number.isFinite(statsScore1) && Number.isFinite(statsScore2)
        // 回合图标里的非 0 位数就是该队拿到的回合数，接口没有 score1/score2 时用它还原地图比分。
        const roundWins = icon => String(icon ?? '').replace(/null/gi, '').replace(/,/g, '').split('').filter(value => value !== '0').length
        const iconScore = { t1: roundWins(row.homeWinIcon), t2: roundWins(row.awayWinIcon) }
        const hasIconScore = iconScore.t1 + iconScore.t2 > 0
        if (finished && !scores && !hasStatsScore && !hasIconScore) continue
        const total = hasStatsScore
            ? { t1: String(statsScore1), t2: String(statsScore2) }
            : hasIconScore ? { t1: String(iconScore.t1), t2: String(iconScore.t2) } : null
        const bpItem = bp.get(Number(row.mapId))
        const picked = bpItem && Number(bpItem.type) === 2 ? bpTeamSide(bpItem, match) : ''
        bouts.push({
            bout_num: String(row.boxNum || bouts.length + 1),
            map_name: meta.zh,
            map_name_en: meta.en,
            map_icon: bpItem?.mapUrl || meta.image,
            map_logo: bpItem?.mapUrl || meta.image,
            bp_act: picked ? `${picked}_pick` : '',
            status: finished ? '2' : hasStatsScore || hasIconScore ? '2' : '0',
            display: '1',
            // 官方接口的 score1/score2 才是正确的地图总分；scores 只是小分记录。
            t1_stats: { all_score: total?.t1 ?? '', fh_score: '', sh_score: '' },
            t2_stats: { all_score: total?.t2 ?? '', fh_score: '', sh_score: '' },
            scores,
            scores_text: scores,
            ...(statsRow ? { ...sideStats(statsRow, 'all'), ...sideStats(statsRow, 'ct'), ...sideStats(statsRow, 't'), ...prStats(statsRow) } : {})
        })
    }
    return bouts
}
async function liveSnapshot(namiMatchId) {
    const id = String(namiMatchId || '')
    if (!id || typeof WebSocket === 'undefined') return null
    return cached(`live:${id}`, 4000, () => new Promise(resolve => {
        let socket
        let settled = false
        const finish = value => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            try { socket?.close() } catch {}
            resolve(value)
        }
        const timer = setTimeout(() => finish(null), 3500)
        try {
            socket = new WebSocket('wss://wss-nami.wmpvp.com', {
                headers: { Origin: 'https://data.wanmei.com', 'User-Agent': APP_HEADERS['User-Agent'] }
            })
        } catch {
            clearTimeout(timer)
            resolve(null)
            return
        }
        socket.addEventListener('open', () => {
            try {
                socket.send('ping')
                socket.send(JSON.stringify({ messageType: 10001, messageData: { match_id: id } }))
            } catch { finish(null) }
        })
        socket.addEventListener('message', event => {
            const text = typeof event.data === 'string' ? event.data : ''
            if (!text.startsWith('{')) return
            let body
            try { body = JSON.parse(text) } catch { return }
            if (body?.messageType === 10002 && body.messageData && typeof body.messageData === 'object') finish(body.messageData)
        })
        socket.addEventListener('error', () => finish(null))
        socket.addEventListener('close', () => finish(null))
    })).catch(() => null)
}
function liveSide(side) {
    return Number(side) === 1 ? 'T' : Number(side) === 2 ? 'CT' : ''
}
function oppositeSide(side) {
    return side === 'T' ? 'CT' : side === 'CT' ? 'T' : ''
}
function livePlayers(team, avatars) {
    return (Array.isArray(team?.players) ? team.players : []).map(player => {
        const stats = Array.isArray(player.stats) ? player.stats : []
        const kills = Number(stats[0]) || 0
        const deaths = Number(stats[2]) || 0
        const assists = Number(stats[3]) || 0
        const adr = Number(stats[7])
        const avatar = avatars?.get(String(player.name || '').toLowerCase()) || ''
        return {
            id: String(player.id || ''), name: player.name || '',
            logo: avatar, portrait: avatar, kill: kills, death: deaths, assist: assists,
            kd: deaths ? (kills / deaths).toFixed(2) : '',
            adr: Number.isFinite(adr) ? adr : '',
            kast: '', rating: '', kpr: '', dpr: '', swing: '', fk: '', fd: ''
        }
    })
}
function liveInfo(match, live, avatars) {
    if (!live?.home || !live?.away) return null
    const homeIsOne = !match.namiTeam1Id || String(live.home.id) === String(match.namiTeam1Id)
    const one = homeIsOne ? live.home : live.away
    const two = homeIsOne ? live.away : live.home
    const meta = mapMeta(live.map?.id)
    const mapScore = team => (Number(team.fh_score) || 0) + (Number(team.sh_score) || 0) + (Number(team.m_score) || 0)
    const round = Number(live.round_num) || 0
    const secondHalf = round > 12
    const firstSide = side => {
        const current = liveSide(side)
        return secondHalf ? oppositeSide(current) : current
    }
    return {
        map_name: meta.zh, map_name_en: meta.en, map_icon: MAP_IMAGE(meta.en),
        round,
        status: Number(live.single_status_id) || 2,
        series: { t1: Number(one.score) || 0, t2: Number(two.score) || 0 },
        map_score: { t1: mapScore(one), t2: mapScore(two) },
        half: {
            t1: { fh: Number(one.fh_score) || 0, sh: Number(one.sh_score) || 0, ot: Number(one.m_score) || 0 },
            t2: { fh: Number(two.fh_score) || 0, sh: Number(two.sh_score) || 0, ot: Number(two.m_score) || 0 }
        },
        side: { t1: liveSide(one.side), t2: liveSide(two.side) },
        halfSide: {
            t1: { fh: firstSide(one.side), sh: oppositeSide(firstSide(one.side)) },
            t2: { fh: firstSide(two.side), sh: oppositeSide(firstSide(two.side)) }
        },
        players: { t1: livePlayers(one, avatars), t2: livePlayers(two, avatars) }
    }
}
const HISTORY_FILE = path.join(process.env.APPDATA || process.env.HOME || process.cwd(), '茗韵时光', 'esports-pw-live-history.json')
function loadLiveHistory() {
    try {
        const data = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'))
        return new Map(Object.entries(data || {}).filter(([key, value]) => key && value && typeof value === 'object'))
    } catch {
        return new Map()
    }
}
const liveHistory = loadLiveHistory()
let historyTimer
function saveLiveHistory() {
    clearTimeout(historyTimer)
    historyTimer = setTimeout(() => {
        try {
            while (liveHistory.size > 40) liveHistory.delete(liveHistory.keys().next().value)
            fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true })
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(Object.fromEntries(liveHistory)))
        } catch {}
    }, 1000)
}
function matchDetail(match, live, avatars) {
    const info = matchInfo(match)
    const overall = (match.statsDTOList || []).find(row => String(row.mapDTO?.nameEn || '').toLowerCase() === 'all')
    const bouts = boutsState(match)
    const historyKey = String(match.namiMatchId || match.matchId || '')
    const history = liveHistory.get(historyKey) || {}
    for (const bout of bouts) {
        const saved = history[bout.map_name_en]
        if (!saved) continue
        if (!bout.t1_stats.all_score) bout.t1_stats.all_score = saved.t1
        if (!bout.t2_stats.all_score) bout.t2_stats.all_score = saved.t2
        if (!(bout.t1_pr_stats || []).length && saved.players?.t1?.length) {
            bout.t1_player_stats = saved.players.t1
            bout.t2_player_stats = saved.players.t2
            bout.t1_pr_stats = saved.players.t1
            bout.t2_pr_stats = saved.players.t2
            const oneSide = saved.side?.t1?.toLowerCase(), twoSide = saved.side?.t2?.toLowerCase()
            if (oneSide === 'ct' || oneSide === 't') {
                bout[`t1_player_stats_${oneSide}`] = saved.players.t1
                bout[`t1_pr_stats_${oneSide}`] = saved.players.t1
            }
            if (twoSide === 'ct' || twoSide === 't') {
                bout[`t2_player_stats_${twoSide}`] = saved.players.t2
                bout[`t2_pr_stats_${twoSide}`] = saved.players.t2
            }
        }
    }
    const state = {
        status: stateOf(match.status),
        t1_score: match.score1 ?? '',
        t2_score: match.score2 ?? '',
        bp_map_item: bpItems(match),
        ...(overall ? { ...sideStats(overall, 'all'), ...sideStats(overall, 'ct'), ...sideStats(overall, 't') } : {})
    }
    const current = liveInfo(match, live, avatars)
    if (current) {
        const hasPlayers = current.players.t1.length > 0 || current.players.t2.length > 0
        history[current.map_name_en] = {
            t1: String(current.map_score.t1), t2: String(current.map_score.t2),
            players: hasPlayers ? current.players : history[current.map_name_en]?.players,
            side: current.side
        }
        liveHistory.set(historyKey, history)
        saveLiveHistory()
        state.status = '1'
        state.t1_score = String(current.series.t1)
        state.t2_score = String(current.series.t2)
        if (hasPlayers) {
            state.t1_player_stats = current.players.t1
            state.t2_player_stats = current.players.t2
            if (current.side.t1 === 'CT' || current.side.t1 === 'T') state[`t1_player_stats_${current.side.t1.toLowerCase()}`] = current.players.t1
            if (current.side.t2 === 'CT' || current.side.t2 === 'T') state[`t2_player_stats_${current.side.t2.toLowerCase()}`] = current.players.t2
        }
        state.live = { map_name: current.map_name, round: current.round }
        const bout = {
            bout_num: String(bouts.findIndex(item => item.map_name_en === current.map_name_en) + 1 || 1),
            map_name: current.map_name, map_name_en: current.map_name_en,
            map_icon: current.map_icon, map_logo: current.map_icon, bp_act: '',
            status: '1', display: '1',
            t1_stats: {
                all_score: String(current.map_score.t1), fh_score: current.half.t1.fh, sh_score: current.half.t1.sh,
                ot_score: current.half.t1.ot, fh_role: current.halfSide.t1.fh, sh_role: current.halfSide.t1.sh
            },
            t2_stats: {
                all_score: String(current.map_score.t2), fh_score: current.half.t2.fh, sh_score: current.half.t2.sh,
                ot_score: current.half.t2.ot, fh_role: current.halfSide.t2.fh, sh_role: current.halfSide.t2.sh
            },
            ...(hasPlayers ? { t1_player_stats: current.players.t1, t2_player_stats: current.players.t2, t1_pr_stats: current.players.t1, t2_pr_stats: current.players.t2 } : {})
        }
        if (hasPlayers && (current.side.t1 === 'CT' || current.side.t1 === 'T')) {
            bout[`t1_player_stats_${current.side.t1.toLowerCase()}`] = current.players.t1
            bout[`t1_pr_stats_${current.side.t1.toLowerCase()}`] = current.players.t1
        }
        if (hasPlayers && (current.side.t2 === 'CT' || current.side.t2 === 'T')) {
            bout[`t2_player_stats_${current.side.t2.toLowerCase()}`] = current.players.t2
            bout[`t2_pr_stats_${current.side.t2.toLowerCase()}`] = current.players.t2
        }
        const index = bouts.findIndex(item => item.map_name_en === current.map_name_en)
        if (index >= 0) bouts[index] = { ...bouts[index], ...bout, bout_num: bouts[index].bout_num }
        else bouts.unshift(bout)
    }
    return {
        mc_info: { ...info, remark: '' },
        tt_info: info.tt_info,
        global_state: state,
        bouts_state: bouts,
        stage_name: match.stageName || ''
    }
}
function predictionInfo(result) {
    if (!result) return null
    const initial = result.initialRankings || {}
    return {
        t1: { name: initial.team1?.name || '', rank: initial.team1?.globalRank ?? '', score: initial.team1?.score ?? '' },
        t2: { name: initial.team2?.name || '', rank: initial.team2?.globalRank ?? '', score: initial.team2?.score ?? '' },
        ifT1: {
            t1: result.ifTeam1Wins?.team1?.scoreChange ?? '',
            t2: result.ifTeam1Wins?.team2?.scoreChange ?? ''
        },
        ifT2: {
            t1: result.ifTeam2Wins?.team1?.scoreChange ?? '',
            t2: result.ifTeam2Wins?.team2?.scoreChange ?? ''
        },
        isVrs: Boolean(result.isVrsResult)
    }
}
function normalizeEvent(row) {
    const start = Number(row.startTime) || 0
    const end = Number(row.endTime) || 0
    const upstream = Number(row.status)
    const status = upstream === 3 ? 'past' : upstream === 1 ? 'live' : upstream === 2 ? 'upcoming'
        : start > Date.now() ? 'upcoming' : end && end < Date.now() ? 'past' : 'live'
    return {
        ...row,
        basic_info: {
            id: String(row.eventId ?? row.id ?? ''),
            disp_name: row.nameZh || row.name || '',
            name: row.nameZh || row.name || '',
            name_en: row.name || '',
            logo: row.logo || '',
            cover: row.thumbnail || row.background || '',
            start_time: stamp(start),
            end_time: stamp(end),
            status,
            city_name: row.regionDTO?.locationCn || '',
            bonus: row.prize || '',
            grade_label: row.level || '',
            special_grade_label: row.important ? '重点赛事' : ''
        },
        teams: (row.teamDTOList || []).map(team => ({
            team: { id: String(team.teamId || ''), name: team.name || '', logo: team.logoBlack || team.logoWhite || team.logo || '' }
        }))
    }
}
function rankRow(row) {
    const labels = { 1: '欧洲', 2: '美洲', 3: '亚洲', 4: '大洋洲', 5: '中国' }
    return {
        id: String(row.hltvId || row.teamId || ''),
        team_id: String(row.hltvId || row.teamId || ''),
        nami_id: String(row.teamId || ''),
        hltv_id: String(row.hltvId || ''),
        rank: Number(row.rank) || '',
        score: row.score ?? '',
        name: row.teamName || '',
        logo: row.teamLogo || row.teamLogoBlack || '',
        rank_change: row.rankingChanges ?? '',
        region_name: labels[Number(row.region)] || '',
        players: (row.players || []).map(player => ({
            id: String(player.hltvId || player.playerId || ''),
            name: player.name || '',
            logo: player.logo || '',
            portrait: player.logo || ''
        }))
    }
}
function statTable(section, mapping, limit = 100) {
    const people = new Map((section?.personalDetail || []).map(row => [String(row.id), row]))
    const metrics = new Map((section?.scoreDetails || []).map(row => [row.name, row.detail || []]))
    const order = metrics.get('Rating') || metrics.get('使用次数') || []
    const rows = []
    const seen = new Set()
    for (const entry of order) {
        const id = String(entry.id)
        if (seen.has(id)) continue
        const person = people.get(id)
        if (!person) continue
        seen.add(id)
        const row = { id, rank: rows.length + 1, name: person.name || '', portrait: person.logoUrl || '', logo: person.logoUrl || '' }
        for (const [label, key] of Object.entries(mapping)) {
            const hit = (metrics.get(label) || []).find(item => String(item.id) === id)
            if (hit) row[key] = hit.score
        }
        rows.push(row)
        if (rows.length >= limit) break
    }
    return rows
}

async function matchListFor(day) {
    const key = `matches:${day}`
    return cached(key, 20000, async () => {
        const rows = []
        const seen = new Set()
        let page = 1
        let total = 1
        do {
            const data = await api('getMatchList', { gameType: 2, matchTime: `${day} 00:00:00`, page, pageSize: 100 }, 20000)
            const response = data?.matchResponse || {}
            for (const row of response.dtoList || []) {
                const id = String(row.matchId || row.id || '')
                if (id && !seen.has(id)) {
                    seen.add(id)
                    rows.push(row)
                }
            }
            total = Number(response.itemCount) || rows.length
            page += 1
        } while (rows.length < total && page <= 3)
        return rows
    })
}

async function eventCatalog() {
    return cached('event:catalog', 10 * 60 * 1000, async () => {
        const rows = []
        const seen = new Set()
        let page = 1
        let total = 1
        do {
            const data = await api('event/getEventList', { gameType: 2, pageNum: page, pageSize: 100 }, 10 * 60 * 1000)
            const response = data?.eventResponse || {}
            for (const row of response.dtoList || []) {
                const id = String(row.eventId || '')
                if (id && !seen.has(id)) {
                    seen.add(id)
                    rows.push(row)
                }
            }
            total = Number(response.itemCount) || rows.length
            page += 1
        } while (rows.length < total && page <= 4)
        return rows
    })
}

function monthKey(offset = 0) {
    const value = new Date()
    value.setDate(1)
    value.setMonth(value.getMonth() + offset)
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}`
}

async function calendarMonth(month) {
    return cached(`calendar:${month}`, 30 * 60 * 1000, async () => {
        const rows = await api('calender/eventList', { startDate: month, gameType: 2 }, 30 * 60 * 1000)
        return Array.isArray(rows) ? rows : []
    })
}

async function pastEventCatalog() {
    const months = Array.from({ length: 12 }, (_, index) => monthKey(-index))
    const pages = await Promise.all(months.map(month => calendarMonth(month).catch(() => [])))
    const now = Date.now()
    const seen = new Set()
    const rows = []
    for (const row of pages.flat()) {
        const id = String(row?.eventId || '')
        if (!id || seen.has(id)) continue
        const end = Number(row.endTime) || 0
        if (!end || end >= now) continue
        seen.add(id)
        rows.push(normalizeCalendarEvent(row))
    }
    return rows
}

function normalizeCalendarEvent(row) {
    return {
        ...row,
        basic_info: {
            id: String(row.eventId || ''),
            disp_name: row.name || '',
            name: row.name || '',
            name_en: '',
            logo: row.logo || '',
            cover: row.thumbnail || '',
            start_time: stamp(row.startTime),
            end_time: stamp(row.endTime),
            status: 'past',
            city_name: row.location || '',
            bonus: row.prize || '',
            grade_label: '',
            special_grade_label: ''
        },
        teams: (row.teamList || []).map(team => ({
            team: { id: String(team.hltvId || team.id || ''), name: team.name || '', logo: team.logoBlack || team.logo || '' }
        })),
        win_team: row.championTeam ? { name: row.championTeam.name || '', logo: row.championTeam.logo || '' } : null
    }
}

async function resolveTeam(id) {
    const rows = await api('team/rank', { gameType: 2, page: 1, pageSize: 100 }, 10 * 60 * 1000).catch(() => [])
    const match = (rows || []).find(row => String(row.hltvId) === String(id) || String(row.teamId) === String(id))
    return String(match?.hltvId || id)
}

function liveRooms(match) {
    const rooms = []
    const seenRooms = new Set(), seenStreamers = new Set()
    const push = room => {
        const key = `${room.platform}:${room.room_id}`
        if (!room.url || seenRooms.has(key)) return
        if (room.streamer && seenStreamers.has(room.streamer)) return
        seenRooms.add(key)
        if (room.streamer) seenStreamers.add(room.streamer)
        rooms.push(room)
    }
    for (const streamer of BUILTIN_STREAMERS) push({ ...streamer })
    for (const room of (Array.isArray(match?.liveRoomInfoList) ? match.liveRoomInfoList : [])) {
        const platform = LIVE_PLATFORMS[Number(room?.platform)]
        const roomId = String(room?.roomId || '')
        if (!platform || !roomId) continue
        const key = `${platform.platform}:${roomId}`
        push({
            name: STREAMER_NAMES[key] || `${platform.name.replace('直播', '')} ${roomId}`,
            streamer: STREAMER_NAMES[key] || '',
            platform: platform.platform,
            room_id: roomId,
            url: platform.url(roomId)
        })
    }
    return rooms
}

async function matchRatings(matchId) {
    return cached(`ratings:${matchId}`, 30000, async () => {
        const result = await gateway('/eventcenter/app/match/getMatchPlayerScoreList', { matchId }, 30000)
        return result || null
    })
}
function scorePlayer(player) {
    const total = Number(player.gradeCnt) || 0
    const buckets = [2, 4, 6, 8, 10]
    const counts = buckets.map(key => Number(player.gradeMap?.[key]) || 0)
    const percents = counts.map(count => total ? Math.round(count / total * 1000) / 10 : 0)
    return {
        id: String(player.hltvId || player.playerId || player.namiId || ''),
        name: player.name || '',
        logo: player.logo || player.logoBlack || '',
        is_coach_player: Boolean(player.coach),
        positions: [],
        score: {
            avg_score: total ? player.score : null,
            user_cnt: total,
            star_num_user_pct: percents,
            star_num_user_cnt: counts
        },
        rating: player.rating ?? '',
        kill: player.kill ?? '',
        death: player.death ?? '',
        kast: player.kast ?? '',
        adr: player.adr ?? '',
        comment: player.commentInfo || null
    }
}

function mapKey(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function analysisMatchRow(row, team, opponent) {
    return {
        mc_info: {
            id: String(row.matchId || ''),
            plan_ts: row.startTime ? String(Math.round(Number(row.startTime) / 1000)) : '',
            format: '',
            t1_info: { id: String(team.id), disp_name: team.name || '', logo: team.logo || '' },
            t2_info: { id: String(opponent.id), disp_name: opponent.name || '', logo: opponent.logo || '' },
            tt_info: { id: String(row.eventId || ''), disp_name: row.eventName || '' }
        },
        tt_info: { id: String(row.eventId || ''), disp_name: row.eventName || '' },
        global_state: { status: '2', t1_score: row.homeScore ?? '', t2_score: row.awayScore ?? '' }
    }
}

function buildComparisonMaps(one, two) {
    const meta = new Map()
    for (const map of [...(one?.map || []), ...(two?.map || [])]) meta.set(mapKey(map.nameEn), map)
    const collect = data => new Map((data?.map_overview_data || []).map(row => [mapKey(row.mapName), row]))
    const first = collect(one), second = collect(two)
    const wins = record => Number(String(record || '').split('/')[0]) || 0
    const percent = value => String(value ?? '').replace('%', '')
    const keys = [...new Set([...first.keys(), ...second.keys()])]
    return keys.map(key => {
        const map = meta.get(key) || {}
        const a = first.get(key) || {}, b = second.get(key) || {}
        return {
            name: map.nameEn || a.mapName || b.mapName || key,
            name_zh: map.nameZh || a.mapName || b.mapName || key,
            bgm: map.image || '',
            icon: map.image || '',
            t1_rate: percent(a.winRate), t1_win_num: wins(a.winsDrawsLosses),
            t1_pick_rate: percent(a.pickPercent), t1_pick_count: '',
            t1_ban_rate: percent(a.banPercent), t1_ban_count: '',
            t2_rate: percent(b.winRate), t2_win_num: wins(b.winsDrawsLosses),
            t2_pick_rate: percent(b.pickPercent), t2_pick_count: '',
            t2_ban_rate: percent(b.banPercent), t2_ban_count: ''
        }
    })
}

function analysisPlayers(rows, overallRows = []) {
    const overall = new Map((Array.isArray(overallRows) ? overallRows : []).map(row => [String(row.playerId || ''), row]))
    return (Array.isArray(rows) ? rows : []).map(player => {
        const stats = overall.get(String(player.playerId || '')) || {}
        const kills = Number(stats.kills) || 0
        const deaths = Number(stats.deaths) || 0
        return {
            id: String(player.playerId || ''), name: player.name || '',
            logo: player.avatar || '', half_logo: player.avatar || '', portrait: player.avatar || '',
            Rating: player.rating ?? '', rating: player.rating ?? '',
            adr: player.adr ?? '', kast: player.kast ?? '', kpr: player.kpr ?? '', dpr: player.dpr ?? '',
            kill: kills || '', death: deaths || '', kd: deaths ? (kills / deaths).toFixed(2) : ''
        }
    })
}

function teamSummary(rows, recent) {
    const list = Array.isArray(rows) ? rows : []
    const average = key => {
        const values = list.map(row => Number.parseFloat(String(row[key] ?? '').replace('%', ''))).filter(Number.isFinite)
        return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2) : ''
    }
    const kills = list.reduce((sum, row) => sum + (Number(row.kill) || 0), 0)
    const deaths = list.reduce((sum, row) => sum + (Number(row.death) || 0), 0)
    const total = recent.length
    const wins = recent.filter(row => Number(row.homeScore) > Number(row.awayScore)).length
    return {
        win_rate: total ? String(Math.round(wins / total * 100)) : '',
        rating: average('rating'), adr: average('adr'),
        kd: deaths ? (kills / deaths).toFixed(2) : ''
    }
}

function teamObject(team) {
    return { id: String(team?.teamId || ''), name: team?.name || '', logo: team?.logoBlack || team?.logoWhite || team?.logo || '' }
}

function integralStandings(rows) {
    const groups = new Map()
    for (const row of Array.isArray(rows) ? rows : []) {
        const key = row.groupTitle || row.stageNameZh || '小组赛'
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(row)
    }
    return [...groups.entries()].map(([group, list]) => ({
        group,
        rows: [...list]
            .sort((a, b) => (Number(b.win) - Number(a.win)) || (Number(a.lose) - Number(b.lose)) || (Number(b.roundDif) - Number(a.roundDif)))
            .map((row, index) => ({
                rank: index + 1,
                team: { id: String(row.teamId || row.teamHltvId || ''), name: row.teamName || '', logo: row.teamLogo || '' },
                win: row.win ?? '', lose: row.lose ?? '', score: row.score ?? '',
                round_diff: row.roundDif ?? '', stage: row.stageNameZh || ''
            }))
    }))
}

export async function pwRequest(operation, input = {}) {
    const p = input || {}
    const page = integer(p.page, 1, 1000)
    const limit = integer(p.limit, 30)
    switch (operation) {
        case 'matches': {
            const day = p.date ? String(p.date).slice(0, 10) : dayOf()
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日期格式无效')
            const rows = (await matchListFor(day)).filter(row => stateOf(row.status) !== '2')
            return { matches: rows.map(matchRow), page: 1 }
        }
        case 'results': {
            const day = p.date ? String(p.date).slice(0, 10) : dayOf()
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日期格式无效')
            const rows = (await matchListFor(day)).filter(row => stateOf(row.status) === '2')
            return { matches: rows.map(matchRow), page: 1, has_more: false }
        }
        case 'events': {
            const past = p.status === 'past'
            const rows = past
                ? await pastEventCatalog()
                : (await eventCatalog()).map(normalizeEvent)
                    .filter(row => row.basic_info.disp_name && row.basic_info.status !== 'past')
            const filtered = rows
                .filter(row => past ? row.basic_info.status === 'past' : row.basic_info.status !== 'past')
                .sort((a, b) => past
                    ? String(b.basic_info.end_time).localeCompare(String(a.basic_info.end_time))
                    : String(a.basic_info.start_time).localeCompare(String(b.basic_info.start_time)))
            const items = filtered.slice((page - 1) * limit, page * limit)
            return { items, list: items, page, has_more: page * limit < filtered.length }
        }
        case 'ranking': {
            if (p.kind === 'player') {
                const rows = await api('player/radar/home', { gameType: 2 }, 10 * 60 * 1000)
                const items = (rows || []).map((row, index) => ({
                    id: String(row.playerId || ''),
                    rank: index + 1,
                    name: row.name || '',
                    portrait: row.img || '',
                    logo: row.img || '',
                    rating: row.rating ?? '',
                    adr: row.adr ?? '',
                    kast: row.kast ?? '',
                    kpr: row.kpr ?? '',
                    swing: row.swing ?? '',
                    team_name: row.teamName || '',
                    team_logo: row.teamImage || '',
                    event_name: row.eventName || ''
                }))
                return { items, page: 1, limit: items.length, total_rows: items.length, source: '完美世界电竞', source_url: 'https://data.wanmei.com/csgo/players' }
            }
            const rows = await api('team/rank', { gameType: 2, page, pageSize: limit }, 10 * 60 * 1000)
            const items = (rows || []).map(rankRow)
            return {
                items, page, limit, total_rows: items.length < limit ? (page - 1) * limit + items.length : 100,
                source: '完美世界电竞 · 世界战队排名',
                source_url: 'https://data.wanmei.com/csgo/teams'
            }
        }
        case 'detail': {
            const id = identifier(p.id)
            const data = await api('getMatchDetail', { gameType: 2, matchId: id }, 12000)
            const match = data?.match
            if (!match) throw new Error('该比赛暂未提供详情')
            const [prediction, live, playerAnalysis] = await Promise.all([
                match.eventId
                    ? api('event/getRankScoreChangePredict', { gameType: 2, eventId: match.eventId, matchId: id }, 60000).catch(() => null)
                    : null,
                stateOf(match.status) === '1' ? liveSnapshot(match.namiMatchId) : null,
                stateOf(match.status) === '1' ? api('getPlayerAnalysisByMatch', { gameType: 2, matchId: id }, 60000).catch(() => null) : null
            ])
            const avatars = new Map()
            for (const group of Array.isArray(playerAnalysis) ? playerAnalysis : []) {
                for (const player of group.playerStatsList || []) {
                    if (player.name && player.avatar) avatars.set(String(player.name).toLowerCase(), player.avatar)
                }
            }
            return { match: matchDetail(match, live, avatars), prediction: predictionInfo(prediction), live_rooms: liveRooms(match) }
        }
        case 'prediction': {
            const data = await api('event/getRankScoreChangePredict', {
                gameType: 2, eventId: identifier(p.eventId), matchId: identifier(p.matchId)
            }, 60000)
            return predictionInfo(data)
        }
        case 'event': {
            const id = identifier(p.id)
            const [detail, census, integral] = await Promise.all([
                api('event/getEventDetail', { gameType: 2, eventId: id }, 10 * 60 * 1000),
                api('event/eventCensusData', { matchId: id, darkType: 1, data_source: 1 }, 10 * 60 * 1000).catch(() => null),
                api('getEventIntegralRank', { gameType: 2, eventId: id }, 10 * 60 * 1000).catch(() => [])
            ])
            const event = detail?.eventDetail
            if (!event) throw new Error('该赛事暂未提供详情')
            const teams = (event.teamDTOList || []).map(team => ({
                team: { id: String(team.teamId || ''), name: team.name || '', logo: team.logoBlack || team.logoWhite || team.logo || '' }
            }))
            const teamById = new Map((event.teamDTOList || []).map(team => [String(team.teamId), team]))
            const basic = normalizeEvent(event).basic_info
            return {
                basic,
                team_list: teams,
                cur_team_rank: (event.prizeList || []).map((row, index) => {
                    const team = teamById.get(String(row.teamId))
                    return {
                        rank: String(row.rank || '').replace(/[^\d-]/g, '') || index + 1,
                        rank_desc: row.rank || '',
                        bonus: row.prize1 || '',
                        team: team ? { id: String(team.teamId), name: team.name, logo: team.logoBlack || team.logoWhite || '' } : null
                    }
                }),
                maps: (census?.maps?.personalDetail || []).map(map => ({ name: map.name, logo: map.logoUrl, url: map.logoUrl })),
                integral: integralStandings(integral),
                relation: detail?.relation || [],
                prize_list: event.prizeList || []
            }
        }
        case 'event-matches': {
            const rows = []
            let current = page
            let total = 1
            do {
                const data = await api('event/getMatchList', { eventId: identifier(p.id), page: current, pageSize: 100 }, 60000)
                const response = data?.matchResponse || {}
                rows.push(...(response.dtoList || []))
                total = Number(response.itemCount) || rows.length
                current += 1
            } while (rows.length < total && current <= 3)
            return { matches: rows.map(matchRow), page, has_more: rows.length < total }
        }
        case 'stages': {
            const eventId = identifier(p.id)
            const [stages, liveData] = await Promise.all([
                api('match/schedule/stage', { gameType: 2, eventId }, 10 * 60 * 1000),
                api('event/getMatchList', { eventId, page: 1, pageSize: 200 }, 30000).catch(() => null)
            ])
            const liveById = new Map((liveData?.matchResponse?.dtoList || []).map(row => [String(row.matchId || row.id || ''), row]))
            const details = await Promise.all((stages || []).map(stage =>
                api('match/schedule/detail', { gameType: 2, eventId, stageId: stage.stageId }, 10 * 60 * 1000).catch(() => null)))
            return (stages || []).map((stage, index) => {
                const detail = details[index] || {}
                const groups = []
                for (const [key, label] of [['upperList', '胜者组'], ['lowerList', '败者组']]) {
                    const rounds = (detail[key] || []).filter(round => Array.isArray(round) && round.length)
                    if (rounds.length) groups.push({
                        id: `${stage.stageId}-${key}`,
                        name: label,
                        graph: JSON.stringify({ rounds: rounds.map(round => ({
                            basic: { name: round[0]?.roundName || '轮次' },
                            matches: round.map(item => bracketMatch(item, liveById)).filter(Boolean)
                        })) })
                    })
                }
                const finals = (detail.finalList || []).filter(item => item && (item.homeId || item.awayId))
                if (finals.length) groups.push({
                    id: `${stage.stageId}-final`,
                    name: '决赛',
                    graph: JSON.stringify({ rounds: [{ basic: { name: '决赛' }, matches: finals.map(item => bracketMatch(item, liveById)).filter(Boolean) }] })
                })
                return {
                    stageInfo: { id: String(stage.stageId || ''), name: stage.name || '赛段', desc: stage.description || '' },
                    groups
                }
            })
        }
        case 'event-stats': {
            const data = await api('event/eventCensusData', { matchId: identifier(p.id), darkType: 1, data_source: 1 }, 5 * 60 * 1000)
            return {
                player_data: statTable(data?.players, PLAYER_METRICS, 100),
                team_data: statTable(data?.teams, TEAM_METRICS, 100)
            }
        }
        case 'comments': {
            const matchId = identifier(p.matchId || p.id)
            const pageNumber = integer(p.page, 1, 1000)
            const pageSize = integer(p.limit, 20, 50)
            const query = { commentId: 0, entityId: matchId, entityType: 8, pageNum: pageNumber, pageSize, sort: 2, type: 1, onlyOwner: 'false', ratingType: 0 }
            const [count, data] = await Promise.all([
                gateway('/appuser/community/comment/getCommentCount', { entityType: 8, entityId: matchId }, 30000).catch(() => null),
                gateway('/appuser/community/comment/getCommentList', query, 20000)
            ])
            const comments = data?.commentResponse?.commentDTOS || []
            const total = Number(count?.count) || comments.length
            return {
                total, page: pageNumber, limit: pageSize, has_more: pageNumber * pageSize < total,
                list: comments.map(comment => ({
                    comment_id: String(comment.commentId || ''),
                    content: comment.content || '',
                    time: comment.createTimeText || '',
                    floor: comment.floor || '',
                    likes: comment.likeCount || 0,
                    dislikes: 0,
                    images: comment.image ? [comment.image] : [],
                    sub_count: Number(comment.replyCount) || 0,
                    user_data: {
                        username: comment.userName || '完美用户',
                        avatar_url: comment.userDTO?.avatar || ''
                    }
                }))
            }
        }
        case 'team-detail': {
            const canonical = await resolveTeam(p.id || p.teamId)
            const params = { gameType: 2, teamId: canonical, hltvId: canonical }
            const [detail, mapStats, matchStats, recent] = await Promise.all([
                api('team/detail', params, 10 * 60 * 1000),
                api('team/map/stats', params, 10 * 60 * 1000).catch(() => null),
                api('team/match/stats', params, 10 * 60 * 1000).catch(() => null),
                api('team/recent/matches', params, 5 * 60 * 1000).catch(() => null)
            ])
            const team = detail || {}
            return {
                id: canonical,
                name: team.name || '',
                logo: team.logo || team.whiteLogo || '',
                rank: team.rank ?? '',
                score: team.score ?? '',
                hltv_rank: team.hltvRank ?? '',
                hltv_score: team.hltvScore ?? '',
                nami_id: String(team.namiId || ''),
                roster: (team.playerList || []).map(player => ({
                    id: String(player.playerId || ''),
                    name: player.name || '',
                    image: player.logo || '',
                    country: player.country || '',
                    country_logo: player.countryLogo || '',
                    rating: player.rating ?? '',
                    maps: player.maps ?? '',
                    positions: Array.isArray(player.positions) ? player.positions.filter(item => typeof item === 'string') : [],
                    coach: Boolean(player.coach),
                    time: player.timeOnTeam || ''
                })),
                honors: (team.teamHonorList || []).map(item => ({
                    id: String(item.id || ''), name: item.name || '', logo: item.logo || '', rank: item.rank || '', date: stamp(item.timestamp, false)
                })),
                history: (team.vrsRankHistory || team.rankHistory || []).slice(-24).map(item => ({
                    date: item.time || '', score: item.desc || '', rank: item.stats || ''
                })),
                maps: (mapStats?.map || []).map(map => ({ name: map.nameZh, name_en: map.nameEn, image: map.image })),
                map_overview: (mapStats?.map_overview_data || []).map(row => ({
                    name: row.mapName, win_rate: row.winRate, picks: row.pickPercent, bans: row.banPercent,
                    record: row.winsDrawsLosses, rounds: row.totalRounds
                })),
                recent: (recent?.matchDTOList || []).map(row => ({
                    mc_info: {
                        id: String(row.matchId || ''),
                        plan_ts: row.startTime ? String(Math.round(Number(row.startTime) / 1000)) : '',
                        format: '',
                        t1_info: { id: canonical, disp_name: team.name || '', logo: team.logo || '' },
                        t2_info: { id: String(row.teamId || ''), disp_name: row.teamName || '', logo: row.teamLogo || '' },
                        tt_info: { id: String(row.eventId || ''), disp_name: row.eventName || '' }
                    },
                    tt_info: { id: String(row.eventId || ''), disp_name: row.eventName || '' },
                    global_state: { status: '2', t1_score: row.homeScore ?? '', t2_score: row.awayScore ?? '' }
                })),
                match_stats: matchStats || []
            }
        }
        case 'player-detail': {
            const playerId = identifier(p.id || p.playerId)
            const [detail, career] = await Promise.all([
                api('player/stat/detail', { gameType: 2, playerId }, 10 * 60 * 1000),
                api('player/career', { playerId }, 10 * 60 * 1000).catch(() => [])
            ])
            const data = detail || {}
            const basic = data.basicInfo || {}
            return {
                id: String(data.playerId || playerId),
                name: basic.playerName || '',
                real_name: basic.realName || '',
                image: basic.playerImage || '',
                country: basic.country || '',
                country_logo: basic.countryLogo || '',
                team: basic.teamId ? { id: String(basic.teamId), name: basic.teamName || '', logo: basic.teamLogo || '' } : null,
                prize: basic.prize || '',
                major_winner: basic.achievements?.major_winner || '',
                map_count: data.map_count ?? '',
                top20: basic.top20 || [],
                avg: Object.entries(data.player_avg_data || {}).map(([key, value]) => ({
                    key, label: value.desc || key, score: value.score ?? '', grade: value.grade || '',
                    percent: Number.parseFloat(value.left_percent) || 0
                })),
                roles: Object.entries(data.role_stats_data?.both_sides || {}).map(([key, value]) => ({
                    key, label: ROLE_LABELS[key] || key, score: value.score ?? '',
                    percent: Number.parseFloat(value.progress_width) || 0
                })),
                side_ratings: {
                    ct: data.side_ratings?.ct_rating ?? '',
                    t: data.side_ratings?.t_rating ?? ''
                },
                teammates: (data.teammates || []).map(player => ({
                    id: String(player.playerId || ''), name: player.nick_name || '', image: player.img || '',
                    country: player.country || '', country_logo: player.countryLogo || '', rating: player.rating ?? ''
                })),
                honors: basic.honorList || [],
                career: (career || []).map(row => ({ year: row.year, honors: row.csHonorList || [] }))
            }
        }
        case 'analysis': {
            const id = identifier(p.id)
            const detail = await api('getMatchDetail', { gameType: 2, matchId: id }, 15000)
            const match = detail?.match
            if (!match) throw new Error('该比赛暂未提供分析数据')
            const one = teamObject(match.team1DTO), two = teamObject(match.team2DTO)
            const params = teamId => ({ gameType: 2, teamId, hltvId: teamId })
            const [playerAnalysis, mapOne, mapTwo, recentOne, recentTwo, headToHead] = await Promise.all([
                api('getPlayerAnalysisByMatch', { gameType: 2, matchId: id }, 60000).catch(() => []),
                api('team/map/stats', params(one.id), 10 * 60 * 1000).catch(() => null),
                api('team/map/stats', params(two.id), 10 * 60 * 1000).catch(() => null),
                api('team/recent/matches', params(one.id), 5 * 60 * 1000).catch(() => null),
                api('team/recent/matches', params(two.id), 5 * 60 * 1000).catch(() => null),
                api('team/recent/opponent/matches', { gameType: 2, teamId: one.id, opponentTeamId: two.id }, 5 * 60 * 1000).catch(() => null)
            ])
            const groups = Array.isArray(playerAnalysis) ? playerAnalysis : []
            const overall = (match.statsDTOList || []).find(row => String(row.mapDTO?.nameEn || '').toLowerCase() === 'all') || {}
            const playersOne = analysisPlayers(groups.find(group => String(group.teamId) === one.id)?.playerStatsList, overall.team1PlayerStatsDTOList)
            const playersTwo = analysisPlayers(groups.find(group => String(group.teamId) === two.id)?.playerStatsList, overall.team2PlayerStatsDTOList)
            const recentOneRows = recentOne?.matchDTOList || []
            const recentTwoRows = recentTwo?.matchDTOList || []
            const h2hRows = headToHead?.matchDTOList || []
            return {
                comparison: {
                    t1_player_stats: playersOne,
                    t2_player_stats: playersTwo,
                    t1_stats: teamSummary(playersOne, recentOneRows),
                    t2_stats: teamSummary(playersTwo, recentTwoRows),
                    team_map_stats: buildComparisonMaps(mapOne, mapTwo)
                },
                t1_rec_matches: recentOneRows.map(row => analysisMatchRow(row, one, two)),
                t2_rec_matches: recentTwoRows.map(row => analysisMatchRow(row, two, one)),
                rec_vs_matches: h2hRows.map(row => analysisMatchRow(row,
                    { id: one.id, name: headToHead.homeTeamName || one.name, logo: headToHead.homeTeamLogo || one.logo },
                    { id: two.id, name: headToHead.opponentName || two.name, logo: headToHead.opponentLogo || two.logo }))
            }
        }
        case 'logs':
            return { list: [] }
        case 'score-tabs': {
            const data = await matchRatings(identifier(p.matchId || p.id))
            if (!data || (!data.team1PlayerList?.length && !data.team2PlayerList?.length)) return []
            return [
                { tab: 'match_player', id: 't1', name: data.team1Name || '', logo: data.team1Logo || '' },
                { tab: 'match_player', id: 't2', name: data.team2Name || '', logo: data.team2Logo || '' }
            ]
        }
        case 'scores': {
            const data = await matchRatings(identifier(p.matchId || p.id))
            const teamId = String(p.teamId || '')
            const second = teamId === 't2' || (data?.team2Id && teamId === String(data.team2Id))
            const players = second ? data?.team2PlayerList : data?.team1PlayerList
            return (players || []).map(scorePlayer)
        }
        case 'series':
        case 'series-events':
            throw new Error('完美赛事暂未提供系列赛数据')
        default:
            throw new Error('未知赛事操作')
    }
}

function bracketMatch(row, liveById) {
    if (!row) return null
    const hasTeams = Boolean(row.homeId || row.awayId)
    const matchId = String(row.hltvId || row.matchId || row.id || '')
    if (!matchId) return null
    const live = liveById?.get(matchId) || null
    const played = row.matchTime ? new Date(row.matchTime).getTime() < Date.now() : false
    const hasScore = row.homeScore != null || row.awayScore != null
    const finished = live ? stateOf(live.status) === '2' : played && hasScore
    const ongoing = live ? stateOf(live.status) === '1' : false
    const t1Score = live ? live.score1 ?? '' : row.homeScore ?? ''
    const t2Score = live ? live.score2 ?? '' : row.awayScore ?? ''
    const result = finished
        ? (Number(t1Score) > Number(t2Score) ? 't1' : Number(t1Score) < Number(t2Score) ? 't2' : '')
        : ''
    return {
        absId: hasTeams ? matchId : '',
        status: finished ? 'past' : ongoing ? 'live' : 'upcoming',
        result,
        format: row.box ? `bo${row.box}` : '',
        planTs: row.matchTime ? `${row.matchTime.replace('T', ' ').slice(0, 19)}` : '',
        t1Score,
        t2Score,
        roundName: row.roundName || '',
        t1: { absId: String(row.homeId || ''), nameZh: row.homeName || 'TBD', logo: row.homeLogo || '' },
        t2: { absId: String(row.awayId || ''), nameZh: row.awayName || 'TBD', logo: row.awayLogo || '' }
    }
}
