import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins:[react()],
  base:'./',
  server:{watch:{ignored:['**/release/**','**/src-tauri/**']}},
  build:{
    target:['chrome120','safari15'],
    rollupOptions:{input:['index.html','tray.html']}
  }
})
