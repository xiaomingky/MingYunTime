<script setup>
import SelectionMark from '../components/SelectionMark.vue'
import SongVipBadge from '../components/SongVipBadge.vue'
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import request, { getCommentPlaylist, playlistTracks } from '../api'
import { usePlayerStore } from '../store/player'
import { useUserStore } from '../store/user'
import { useMessageStore } from '../store/message'

const userStore = useUserStore()
const messageStore = useMessageStore()
import { Play, Heart, Share2, Download, Search, Clock, Edit, Trash2, Camera, X, ListPlus, SkipForward } from 'lucide-vue-next'
import SongActionsMenu from '../components/SongActionsMenu.vue'

const route = useRoute()
const router = useRouter()
const playerStore = usePlayerStore()
const playlist = ref(null)
const tracks = ref([])
const loading = ref(false)
const detailError = ref(''), loadingMore = ref(false), hasMore = ref(false), trackOffset = ref(0)
const activeTab = ref('tracks'), comments = ref([]), playlistCommentsCount = ref(0), commentsLoading = ref(false), commentsError = ref('')
let commentRevision = 0
let detailRevision = 0
const fetchDetail = async () => {
    const id = route.params.id
    if (!id) return
    const revision = ++detailRevision
    commentRevision++; comments.value = []; playlistCommentsCount.value = 0; commentsLoading.value = false; commentsError.value = ''; activeTab.value = 'tracks'
    loading.value = true
    detailError.value = ''; playlist.value = userStore.playlists.find(p => String(p.id) === String(id)) || null; tracks.value = []; trackOffset.value = 0; hasMore.value = false; loadingMore.value = false

    try {
        const res = await request.get('/playlist/detail', { params: { id, timestamp: Date.now() } })
        if (revision !== detailRevision) return
        if (res && res.playlist) {
            playlist.value = res.playlist
            if (res.playlist.tracks?.length || !(res.playlist.trackCount || res.playlist.trackIds?.length)) {
                tracks.value = res.playlist.tracks
                trackOffset.value = tracks.value?.length || 0
                hasMore.value = trackOffset.value < Number(res.playlist.trackCount || res.playlist.trackIds?.length || 0)
            } else {
                const trackRes = await request.get('/playlist/track/all', {
                    params: { id, limit: 100, offset: 0, timestamp: Date.now() }
                })
                if (revision !== detailRevision) return
                if (!Array.isArray(trackRes?.songs)) throw new Error(trackRes?.message || '歌单歌曲加载失败，请重试')
                tracks.value = trackRes.songs
                trackOffset.value = Number(trackRes.offset ?? tracks.value.length)
                hasMore.value = trackRes.hasMore ?? (trackOffset.value < Number(res.playlist.trackCount || 0))
            }
        } else {
            throw new Error(res?.message || '歌单详情加载失败，请重试')
        }
    } catch (error) {
        if (revision === detailRevision) detailError.value = error.message
    } finally {
        if (revision === detailRevision) loading.value = false
    }
}
const loadMoreTracks = async () => {
    if (!hasMore.value || loadingMore.value) return
    const revision = detailRevision, id = route.params.id
    loadingMore.value = true; detailError.value = ''
    try {
        const result = await request.get('/playlist/track/all', { params: { id, limit: 100, offset: trackOffset.value } })
        if (revision !== detailRevision) return
        if (!Array.isArray(result?.songs)) throw new Error(result?.message || '歌单分页加载失败，请重试')
        const nextOffset = Number(result.offset ?? trackOffset.value + result.songs.length)
        if (nextOffset <= trackOffset.value && result.hasMore !== false) throw new Error('歌单分页未继续返回数据，请重试')
        const seen = new Set(tracks.value.map(t => String(t.id)))
        tracks.value.push(...result.songs.filter(t => { const key = String(t.id); if (seen.has(key)) return false; seen.add(key); return true }))
        trackOffset.value = nextOffset
        hasMore.value = result.hasMore ?? (nextOffset < Number(playlist.value?.trackCount || 0))
    } catch (error) { if (revision === detailRevision) detailError.value = error.message }
    finally { if (revision === detailRevision) loadingMore.value = false }
}
onBeforeUnmount(() => { detailRevision++; commentRevision++ })

watch(() => route.fullPath, () => fetchDetail(), { immediate: true })

const formatTime = (ms) => {
  const seconds = ms / 1000
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const enqueueAll = () => {
    if (tracks.value.length) playerStore.enqueue(tracks.value)
}

const playNextAll = () => {
    if (tracks.value.length) playerStore.playNext(tracks.value)
}

const toggleLike = async (track) => {
    if (!userStore.isLoggedIn) return messageStore.warning('请先登录后收藏')
    const isLiked = userStore.isSongLiked(track.id)
    try {
        if (await userStore.setSongLiked(track.id, !isLiked)) {
            // If it's the current playing song, sync playerStore state too
            if (String(playerStore.currentSong.id) === String(track.id)) {
                playerStore.isLiked = !isLiked
            }
            messageStore.success(!isLiked ? '已添加到我喜欢的音乐' : '已取消喜欢')
        }
    } catch (e) {
        messageStore.error(e.message || '喜欢状态更新失败，请重试')
    }
}

const selectMode = ref(false)
const selectedIds = ref([])
const toggleSelect = (track) => {
    const idx = selectedIds.value.indexOf(track.id)
    if (idx === -1) selectedIds.value.push(track.id)
    else selectedIds.value.splice(idx, 1)
}
const batchRemoveTracks = async () => {
    if (!selectedIds.value.length || !playlist.value) return
    if (!await messageStore.confirm(`确定要移除选中的 ${selectedIds.value.length} 首歌曲吗？`, '移除歌曲')) return
    const pid = playlist.value.id
    let done = 0
    for (const tid of selectedIds.value) {
        try {
            const res = await playlistTracks('del', pid, tid)
            if (res.code === 200) done++
        } catch (e) {}
    }
    tracks.value = tracks.value.filter(t => !selectedIds.value.includes(t.id))
    if (playlist.value) playlist.value.trackCount = tracks.value.length
    messageStore.success(`已移除 ${done} 首`)
    selectedIds.value = []
    selectMode.value = false
}

const fetchComments = async () => {
    if (!playlist.value?.id) return
    const current = ++commentRevision, id = playlist.value.id, account = userStore.revision
    commentsLoading.value = true; commentsError.value = ''
    try {
        const res = await getCommentPlaylist(id)
        if (current !== commentRevision || id !== playlist.value?.id || account !== userStore.revision) return
        if (res?.code !== 200 || !Array.isArray(res.comments)) throw new Error(res?.message || '歌单评论加载失败，请重试')
        comments.value = res.hotComments?.length ? res.hotComments : res.comments
        playlistCommentsCount.value = res.total || 0
    } catch (err) {
        if (current === commentRevision && account === userStore.revision) commentsError.value = err.message || '歌单评论加载失败，请重试'
    } finally {
        if (current === commentRevision && account === userStore.revision) commentsLoading.value = false
    }
}
watch(() => userStore.revision, () => {
    commentRevision++; comments.value = []; playlistCommentsCount.value = 0; commentsLoading.value = false; commentsError.value = ''
    if (activeTab.value === 'comments') fetchComments()
})

const formatDate = (timestamp) => {
    const date = new Date(timestamp)
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

watch(activeTab, (val) => {
    if (val === 'comments' && !comments.value.length) {
        fetchComments()
    }
})

const isSubscribed = computed(() => {
    if (!playlist.value || !userStore.isLoggedIn) return false
    return userStore.playlists.some(p => Number(p.id) === Number(playlist.value.id))
})

const toggleSubscribe = async () => {
    if (!userStore.isLoggedIn) return messageStore.warning('请先登录后操作')
    const sub = !isSubscribed.value
    const success = await userStore.handleSubscribe(playlist.value.id, sub)
    if (success) {
        // Force refresh user playlists to ensure sidebar and header are updated
        await userStore.fetchUserPlaylists(userStore.profile.userId)
        
        if (sub) {
            playlist.value.subscribedCount++
        } else {
            playlist.value.subscribedCount = Math.max(0, playlist.value.subscribedCount - 1)
        }
        messageStore.success(sub ? '收藏成功' : '已取消收藏')
    } else {
        messageStore.error(sub ? '收藏失败' : '取消收藏失败')
    }
}

// Playlist Management
const showEditModal = ref(false)
const editForm = ref({ name: '', desc: '' })
const isOwner = computed(() => {
    return playlist.value?.creator?.userId === userStore.profile?.userId
})

const openEditModal = () => {
    editForm.value = { 
        name: playlist.value.name, 
        desc: playlist.value.description || '' 
    }
    showEditModal.value = true
}

const handleUpdatePlaylist = async () => {
    if (!editForm.value.name.trim()) return
    const success = await userStore.updatePlaylistInfo(playlist.value.id, editForm.value.name, editForm.value.desc)
    if (success) {
        playlist.value.name = editForm.value.name
        playlist.value.description = editForm.value.desc
        messageStore.success('歌单修改成功')
        showEditModal.value = false
    } else {
        messageStore.error('修改失败')
    }
}

const handleDeletePlaylist = async () => {
    if (!await messageStore.confirm('确定要删除这个歌单吗？', '删除歌单')) return
    const success = await userStore.deletePlaylist(playlist.value.id)
    if (success) {
        messageStore.success('歌单已删除')
        router.push('/')
    } else {
        messageStore.error('删除失败')
    }
}

const fileInput = ref(null)
const triggerCoverUpload = () => {
    fileInput.value?.click()
}
const handleCoverChange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return messageStore.warning('封面不能大于 2MB')
    
    const success = await userStore.updatePlaylistCover(playlist.value.id, file)
    if (success) {
        messageStore.success('封面更新成功')
        fetchDetail() // Refresh to see original cover change
    } else {
        messageStore.error('封面更新失败')
    }
}
</script>

<template>
    <div v-if="detailError" class="playlist-load-status" role="alert">{{ detailError }} <button @click="playlist ? loadMoreTracks() : fetchDetail()">重试</button></div>
  <div class="playlist-detail">
    <div v-if="loading" class="refresh-bar" role="status">正在加载歌曲…</div>
    <template v-if="playlist">
        <div class="detail-header">
            <div class="cover-wrapper" :class="{ owner: isOwner }" @click="isOwner && triggerCoverUpload()">
                <img :src="playlist.coverImgUrl" class="cover-img" />
                <div v-if="isOwner" class="cover-edit-overlay">
                    <Camera :size="24" color="white" />
                    <span>更换封面</span>
                </div>
                <input type="file" ref="fileInput" hidden accept="image/*" @change="handleCoverChange" />
            </div>
            <div class="info">
                <div class="title-row">
                <span class="tag">歌单</span>
                <h1 class="playlist-info-title">{{ playlist.name }}</h1>
                <Edit v-if="isOwner" :size="18" class="edit-icon clickable" @click="openEditModal" />
                </div>
                <div class="creator-row" v-if="playlist.creator">
                <img :src="playlist.creator.avatarUrl" class="avatar" v-if="playlist.creator.avatarUrl" />
                <span class="name">{{ playlist.creator.nickname }}</span>
                <span class="time">{{ new Date(playlist.createTime).toLocaleDateString() }}创建</span>
                </div>
                <div class="actions">
                <button class="play-all" @click="playerStore.playNow(tracks[0], tracks)">
                    <Play :size="16" fill="white" /> 播放全部
                </button>
                <button class="action-btn" @click="enqueueAll">
                    <ListPlus :size="16" /> 加入队列
                </button>
                <button class="action-btn" @click="playNextAll">
                    <SkipForward :size="16" /> 下一首播放
                </button>
                <button class="action-btn" @click="toggleSubscribe">
                    <Heart :size="16" :fill="isSubscribed ? '#EC4141' : 'none'" :color="isSubscribed ? '#EC4141' : 'currentColor'" /> 
                    {{ isSubscribed ? '已收藏' : '收藏' }}({{ (playlist.subscribedCount / 10000).toFixed(1) }}万)
                </button>
                <button class="action-btn" v-if="isOwner" @click="selectMode = !selectMode">
                    <Trash2 :size="16" /> {{ selectMode ? '取消' : '移除歌曲' }}
                </button>
                <button v-if="selectMode && selectedIds.length > 0" class="play-all" style="background:#ff4d4f;" @click="batchRemoveTracks">
                    <Trash2 :size="16" fill="white" /> 删除选中 ({{ selectedIds.length }})
                </button>
                <button class="action-btn" @click="handleDeletePlaylist" v-if="isOwner">
                    <Trash2 :size="16" /> 删除歌单
                </button>
                <button class="action-btn"><Share2 :size="16" /> 分享({{ playlist.shareCount }})</button>
                </div>
                <div class="tags" v-if="playlist.tags && playlist.tags.length">
                标签：<span v-for="tag in playlist.tags" :key="tag" class="tag-item">{{ tag }}</span>
                </div>
                <div class="stats">
                歌曲：<span>{{ playlist.trackCount }}</span>
                播放：<span>{{ (playlist.playCount / 10000).toFixed(1) }}万</span>
                </div>
                <div class="desc" v-if="playlist.description">
                简介：<span>{{ playlist.description }}</span>
                </div>
            </div>
        </div>

        <div class="track-list-container">
            <div class="tabs playlist-section-tabs" role="tablist" aria-label="歌单内容">
                <button type="button" role="tab" class="tab" :aria-selected="activeTab === 'tracks'" :class="{ active: activeTab === 'tracks' }" @click="activeTab = 'tracks'">
                    歌曲列表 <span class="tab-count">{{ playlist.trackCount || tracks.length }}</span>
                </button>
                <button type="button" role="tab" class="tab" :aria-selected="activeTab === 'comments'" :class="{ active: activeTab === 'comments' }" @click="activeTab = 'comments'">
                    评论 <span class="tab-count">{{ playlist.commentCount || playlistCommentsCount }}</span>
                </button>
                <span class="tab is-unavailable" aria-disabled="true" title="当前平台暂未提供收藏者数据">收藏者</span>
            </div>
            
            <table v-show="activeTab === 'tracks'" class="track-table">
                <thead>
                <tr>
                    <th class="col-index">#</th>
                    <th class="col-oper">操作</th>
                    <th class="col-title">标题</th>
                    <th class="col-artist">歌手</th>
                    <th class="col-album">专辑</th>
                    <th class="col-duration">时间</th>
                </tr>
                </thead>
                <tbody>
                <tr v-for="(track, index) in tracks" :key="track.id" @click="playerStore.handleSongClick(track, tracks, $event)" class="track-row" :class="{ active: String(playerStore.currentSong.id) === String(track.id) }">
                    <td class="index-cell">{{ index + 1 < 10 ? '0' + (index + 1) : index + 1 }}</td>
                    <td class="operation-cell">
                        <span v-if="selectMode" class="track-check" @click.stop="toggleSelect(track)">
                            <SelectionMark :checked="selectedIds.includes(track.id)" :size="16" class="check-icon" />
                        </span>
                        <Heart
                          :size="14"
                          class="icon clickable"
                          :class="{ 'text-red': playerStore.isLiked && playerStore.currentSong.id === track.id || userStore.isSongLiked(track.id), 'like-pending': userStore.pendingLikeIds.has(Number(track.id)) }"
                          :aria-busy="userStore.pendingLikeIds.has(Number(track.id))"
                          :fill="(playerStore.isLiked && playerStore.currentSong.id === track.id || userStore.isSongLiked(track.id)) ? '#EC4141' : 'none'"
                          :color="(playerStore.isLiked && playerStore.currentSong.id === track.id || userStore.isSongLiked(track.id)) ? '#EC4141' : 'currentColor'"
                          @click.stop="toggleLike(track)"
                        />
                        <SongActionsMenu :song="track" :list="tracks" compact />
                    </td>
                    <td class="title-cell" :title="track.name">
                        <div class="title-container">
                            <span class="name-text">{{ track.name }}</span>
                            <SongVipBadge :song="track" platform="netease" />
                        </div>
                    </td>
                    <td class="artist-cell" :title="track.ar.map(a => a.name).join('/')">{{ track.ar.map(a => a.name).join('/') }}</td>
                    <td class="album-cell" :title="track.al.name">{{ track.al.name }}</td>
                    <td class="duration-cell">{{ formatTime(track.dt) }}</td>
                </tr>
                </tbody>
            </table>
            <div v-if="activeTab==='tracks' && hasMore" class="playlist-load-status">
                <span>已加载 {{ tracks.length }} / {{ playlist.trackCount }}</span>
                <button :disabled="loadingMore" @click="loadMoreTracks">{{ loadingMore ? '加载中…' : '加载更多歌曲' }}</button>
            </div>

            <!-- Playlist Comment Section -->
            <div v-show="activeTab === 'comments'" class="playlist-comments-view">
                <div v-if="commentsLoading" class="loading-small">加载评论中...</div>
                <div v-else-if="commentsError" class="playlist-load-status" role="alert">{{ commentsError }} <button @click="fetchComments">重试</button></div>
                <div v-else class="comments-list">
                    <div v-for="comment in comments" :key="comment.commentId" class="comment-item">
                        <img :src="comment.user.avatarUrl" class="u-avatar" />
                        <div class="c-body">
                            <div class="c-user">
                                <span class="u-name">{{ comment.user.nickname }}:</span>
                                <span class="c-text">{{ comment.content }}</span>
                            </div>
                            <div v-if="comment.beReplied && comment.beReplied.length" class="c-replied">
                                <span class="u-name">@{{ comment.beReplied[0].user.nickname }}:</span>
                                {{ comment.beReplied[0].content }}
                            </div>
                            <div class="c-footer">
                                <span class="c-time">{{ formatDate(comment.time) }}</span>
                            </div>
                        </div>
                    </div>
                    <div v-if="!comments.length" class="no-data">暂无评论</div>
                </div>
            </div>
        </div>
    </template>
    <!-- 加载骨架屏：按歌曲行形状占位 -->
    <div v-else-if="loading" class="track-skeleton">
        <div v-for="i in 9" :key="i" class="track-skeleton-row">
            <div class="skeleton-block ts-cell idx"></div>
            <div class="skeleton-block ts-cell title"></div>
            <div class="skeleton-block ts-cell artist"></div>
            <div class="skeleton-block ts-cell duration"></div>
        </div>
    </div>
    <div v-else class="empty-state">
        <div class="empty-content">
            <Heart :size="64" color="#eee" />
            <p>该歌单暂无内容或加载失败</p>
            <button class="retry-btn" @click="fetchDetail">重新加载</button>
        </div>
    </div>

    <!-- Edit Modal -->
    <Transition name="modal-pop">
    <div v-if="showEditModal" class="modal-overlay" @click="showEditModal = false">
        <div class="custom-modal edit-modal modal-panel" @click.stop>
            <div class="modal-header">
                <h3>编辑歌单信息</h3>
                <X :size="20" class="clickable" @click="showEditModal = false" />
            </div>
            <div class="modal-body">
                <div class="form-item">
                    <label>歌单名</label>
                    <input type="text" v-model="editForm.name" placeholder="请输入歌单名" />
                </div>
                <div class="form-item">
                    <label>简介</label>
                    <textarea v-model="editForm.desc" placeholder="请输入歌单简介" rows="4"></textarea>
                </div>
            </div>
            <div class="modal-footer">
                <button class="cancel-btn clickable" @click="showEditModal = false">取消</button>
                <button class="save-btn clickable" @click="handleUpdatePlaylist" :disabled="!editForm.name.trim()">保存</button>
            </div>
        </div>
    </div>
    </Transition>
  </div>
</template>

<style scoped>
:deep(.like-pending) { opacity: .45; pointer-events: none; }
.playlist-load-status { display: flex; justify-content: center; align-items: center; gap: 18px; padding: 18px; color: var(--text-secondary); }
.playlist-load-status button { padding: 8px 18px; border: 1px solid var(--primary-color); border-radius: 18px; background: transparent; color: var(--primary-color); cursor: pointer; }
/* 歌曲行骨架屏：与歌曲表格行同节奏（序号/标题/歌手/时长） */
.track-skeleton { padding: 6px 0; }
.track-skeleton-row {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 14px 10px;
    border-bottom: 1px solid rgba(0,0,0,0.04);
}
.ts-cell { height: 13px; }
.ts-cell.idx { width: 26px; }
.ts-cell.title { flex: 4; }
.ts-cell.artist { flex: 2.5; }
.ts-cell.duration { width: 48px; }

.playlist-detail {
  padding: 30px;
  background-color: var(--bg-main);
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.loading {
    text-align: center;
    padding: 100px;
    color: #999;
}
.refresh-bar {
    text-align: center;
    padding: 6px;
    background: rgba(236,65,65,0.08);
    color: var(--primary-color);
    font-size: 12px;
    font-weight: 500;
}

.detail-header {
  display: flex;
  gap: 30px;
  margin-bottom: 30px;
}

.cover-img {
  width: 184px;
  height: 184px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid #eee;
  flex-shrink: 0;
}

.info {
  flex: 1;
  overflow: hidden;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.tag {
  color: var(--primary-color);
  border: 1px solid var(--primary-color);
  padding: 1px 4px;
  border-radius: 2px;
  font-size: 12px;
  white-space: nowrap;
}

.playlist-info-title {
  font-size: 24px;
  font-weight: bold;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.creator-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 15px;
  font-size: 13px;
}

.avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
}

.name {
  color: #507DAF;
  cursor: pointer;
}

.time {
  color: #999;
}

.actions {
  display: flex;
  gap: 10px;
  margin-bottom: 15px;
}

.play-all {
  background-color: var(--primary-color);
  color: white;
  border: none;
  padding: 8px 15px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.action-btn {
  background: white;
  border: 1px solid #ddd;
  padding: 8px 15px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  font-size: 14px;
  white-space: nowrap;
}

.action-btn:hover {
  background: #f5f5f5;
}

.stats, .tags, .desc {
  font-size: 13px;
  margin-bottom: 5px;
  color: #333;
}

.desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.track-list-container {
  margin-top: 20px;
}

.tabs {
  display: flex;
  gap: 30px;
  border-bottom: 1px solid #eee;
  margin-bottom: 10px;
}

.tab {
  padding: 10px 0;
  cursor: pointer;
  font-size: 14px;
}

.tab.active {
  border-bottom: 3px solid var(--primary-color);
  font-weight: bold;
}

.track-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  table-layout: fixed;
}

.track-table th {
  text-align: left;
  color: #999;
  font-weight: normal;
  padding: 8px 10px;
  background-color: #fff;
}

.track-table tr:nth-child(even) {
  background-color: #fafafa;
}

.track-table tr:hover {
  background-color: #f2f2f2;
}

.track-row {
  cursor: pointer;
}

.track-table td {
  padding: 8px 10px;
  color: #333;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.col-index { width: 50px; }
.col-oper { width: 60px; }
.col-title { width: auto; }
.col-artist { width: 20%; }
.col-album { width: 25%; }
.col-duration { width: 70px; }

.index-cell { color: #999; text-align: center; }
.operation-cell { color: #999; display: flex; gap: 8px; opacity: 0.6; }
.artist-cell, .album-cell { color: #666; }
.duration-cell { color: #999; }

.icon:hover {
  color: #333;
  opacity: 1;
}
.remove-icon:hover {
  color: #ff4d4f !important;
}

.title-container {
    display: flex;
    align-items: center;
    gap: 6px;
}

.track-check { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; cursor: pointer; }
.vip-tag-mini {
    font-size: 10px;
    color: var(--primary-color);
    border: 1px solid var(--primary-color);
    padding: 0 3px;
    border-radius: 2px;
    line-height: 12px;
    flex-shrink: 0;
}

.name-text {
    overflow: hidden;
    text-overflow: ellipsis;
}

/* Comments Style */
.playlist-comments-view {
    margin-top: 20px;
    padding-bottom: 50px;
}

.u-avatar {
    width: 35px;
    height: 35px;
    border-radius: 50%;
    margin-right: 12px;
}

.c-body {
    flex: 1;
    font-size: 13px;
    line-height: 1.6;
}

.u-name {
    color: #507daf;
    margin-right: 8px;
    font-weight: 500;
}

.c-text {
    color: #333;
    white-space: pre-wrap;
    word-break: break-all;
}

.c-replied {
    background: #f4f4f4;
    padding: 8px 12px;
    border-radius: 4px;
    margin: 8px 0;
    color: #666;
    font-size: 12px;
}

.c-footer {
    margin-top: 5px;
    font-size: 12px;
    color: #999;
}

.loading-small, .no-data {
    text-align: center;
    padding: 40px;
    color: #999;
}

.empty-state {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #999;
    min-height: 400px;
}

.empty-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 15px;
}

.retry-btn {
    margin-top: 10px;
    padding: 8px 24px;
    border-radius: 20px;
    border: 1px solid #ddd;
    background: white;
    cursor: pointer;
    font-size: 14px;
}

.retry-btn:hover {
    background: #f5f5f5;
}

/* Edit UI Styles */
.cover-wrapper {
    position: relative;
    width: 184px;
    height: 184px;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 8px;
}

.cover-wrapper.owner {
    cursor: pointer;
}

.cover-edit-overlay {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0,0,0,0.5);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: white;
    font-size: 12px;
    gap: 8px;
    opacity: 0;
    transition: opacity 0.3s;
}

.cover-wrapper.owner:hover .cover-edit-overlay {
    opacity: 1;
}

.edit-icon {
    opacity: 0.3;
    transition: opacity 0.2s;
    margin-left: 10px;
}

.edit-icon:hover {
    opacity: 1;
    color: var(--primary-color);
}

.modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0,0,0,0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10000;
}

.custom-modal {
    background: white;
    width: 480px;
    border-radius: 8px;
    overflow: hidden;
}

.modal-header {
    padding: 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid #eee;
}

.form-item {
    padding: 15px 20px;
}

.form-item label {
    display: block;
    margin-bottom: 8px;
    font-size: 14px;
    color: #666;
}

.form-item input, .form-item textarea {
    width: 100%;
    padding: 10px;
    border: 1px solid #ddd;
    border-radius: 4px;
    outline: none;
}

.modal-footer {
    padding: 15px 20px;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    background: #f9f9f9;
}

.cancel-btn, .save-btn {
    padding: 8px 20px;
    border-radius: 20px;
    cursor: pointer;
    font-size: 14px;
}

.cancel-btn {
    background: white;
    border: 1px solid #ddd;
}

.save-btn {
    background: var(--primary-color);
    color: white;
    border: none;
}

.save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
</style>
