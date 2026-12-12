import { esportsProvider } from '../utils/esports-provider'

export async function esports(operation, params = {}) {
    const bridge = window.__ELECTRON_BRIDGE__ || window.bridge
    if (!bridge?.invoke) throw new Error('请在桌面客户端中打开娱乐专区')
    const response = await bridge.invoke('esports:request', { operation, params: { ...params, provider: esportsProvider.value } })
    if (!response?.success) throw new Error(response?.message || '赛事加载失败')
    return response.data
}

export async function esportsLiveStream(url) {
    const bridge = window.__ELECTRON_BRIDGE__ || window.bridge
    if (!bridge?.invoke) throw new Error('请在桌面客户端中打开娱乐专区')
    const response = await bridge.invoke('esports:live-stream', { url })
    if (!response?.success) throw new Error(response?.message || '直播流解析失败')
    return response.data || []
}
