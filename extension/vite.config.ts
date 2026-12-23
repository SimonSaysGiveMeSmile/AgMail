import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// Plugin to copy manifest.json to dist
function copyManifest() {
  return {
    name: 'copy-manifest',
    writeBundle() {
      copyFileSync('manifest.json', 'dist/manifest.json');
    }
  };
}

// Plugin to copy icons folder to dist
function copyIcons() {
  return {
    name: 'copy-icons',
    writeBundle() {
      const iconsDir = 'public/icons';
      const distIconsDir = 'dist/icons';
      
      if (!existsSync(iconsDir)) {
        console.warn(`Icons directory ${iconsDir} not found`);
        return;
      }
      
      // Create dist/icons directory if it doesn't exist
      if (!existsSync(distIconsDir)) {
        mkdirSync(distIconsDir, { recursive: true });
      }
      
      // Copy all icon files
      const files = readdirSync(iconsDir);
      files.forEach(file => {
        const srcPath = join(iconsDir, file);
        const destPath = join(distIconsDir, file);
        
        if (statSync(srcPath).isFile() && (file.endsWith('.png') || file.endsWith('.svg'))) {
          copyFileSync(srcPath, destPath);
          console.log(`Copied ${file} to dist/icons/`);
        }
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), copyManifest(), copyIcons()],
  build: {
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        options: resolve(__dirname, 'src/options/index.html'),
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
        background: resolve(__dirname, 'src/background/index.ts'),
        content: resolve(__dirname, 'src/content/index.ts'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: '[name].js',
        assetFileNames: '[name].[ext]',
      },
    },
    outDir: 'dist',
  },
});

