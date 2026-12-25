import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// The build is one self-contained HTML file, so it can be opened or hosted anywhere.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  test: { include: ['tests/**/*.test.ts'] },
})
