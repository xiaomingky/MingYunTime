import { ref } from 'vue'

const KEY = 'esports-data-provider'
function read() {
    try { return localStorage.getItem(KEY) === 'pw' ? 'pw' : '5e' } catch { return '5e' }
}

export const esportsProvider = ref(read())
export const providerLabel = provider => provider === 'pw' ? '完美世界电竞' : '5EPlay'

export function setEsportsProvider(value) {
    const next = value === 'pw' ? 'pw' : '5e'
    esportsProvider.value = next
    try { localStorage.setItem(KEY, next) } catch {}
}
