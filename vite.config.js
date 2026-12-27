import { defineConfig } from 'vite';

// 상대 경로로 빌드해야 GitHub Pages의 하위 경로에서도 동작한다.
export default defineConfig({ base: './' });
