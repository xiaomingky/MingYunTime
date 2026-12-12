import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import './style.css'
import App from './App.vue'
import './styles/unified-controls.css'
import './styles/editorial-player.css'
import reveal from './directives/reveal'
import { useSettingsStore } from './store/settings'
import { installInterfaceMotion } from './utils/interface-motion'
import { watch } from 'vue'

const app = createApp(App)
const pinia = createPinia()

app.directive('reveal', reveal)
app.use(pinia)
installInterfaceMotion(useSettingsStore(pinia))
const settingsStore = useSettingsStore(pinia)
const applyColorScheme = (scheme) => document.documentElement.setAttribute('data-color-scheme', scheme)
applyColorScheme(settingsStore.colorScheme)
watch(() => settingsStore.colorScheme, applyColorScheme)
app.use(router)
app.mount('#app')
