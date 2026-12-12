import { ipcMain } from 'electron'
import { esportsRequest } from './esports-service.js'
import { pwRequest } from './esports-pw-service.js'

ipcMain.handle('esports:request', async (_event, { operation, params } = {}) => {
    const provider = params?.provider === 'pw' ? 'pw' : '5e'
    const { provider: _provider, ...rest } = params || {}
    try {
        const data = provider === 'pw' ? await pwRequest(operation, rest) : await esportsRequest(operation, rest)
        return { success: true, data }
    } catch (error) {
        return { success: false, message: error.response?.status === 404 ? '该比赛的数据源暂未提供此内容' : error.message || '赛事加载失败' }
    }
})
