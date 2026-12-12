import { onBeforeUnmount, ref } from 'vue'
import { useMessageStore } from '../store/message'
import { usePlayerStore } from '../store/player'

export function useDiscoveryPlayback(loadTracks) {
    const player = usePlayerStore()
    const messages = useMessageStore()
    const pendingPlaylist = ref(null)
    let revision = 0

    function cancel() {
        revision++
        pendingPlaylist.value = null
    }

    async function play(playlist) {
        if (pendingPlaylist.value === playlist.id) return
        const request = ++revision
        const previousSong = player.currentSong
        const previousPlaying = player.isPlaying
        pendingPlaylist.value = playlist.id
        try {
            const tracks = await loadTracks(playlist)
            if (request !== revision || player.currentSong !== previousSong || player.isPlaying !== previousPlaying) return
            if (!tracks?.length) {
                messages.error('这张歌单暂时没有可播放的歌曲')
                return
            }
            void player.playNow(tracks[0], tracks)
        } catch {
            if (request === revision) messages.error('歌单歌曲加载失败，请稍后重试')
        } finally {
            if (request === revision) pendingPlaylist.value = null
        }
    }

    onBeforeUnmount(cancel)
    return { pendingPlaylist, play, cancel }
}
