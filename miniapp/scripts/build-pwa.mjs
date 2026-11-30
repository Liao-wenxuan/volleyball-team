/**
 * H5 编译后的收尾：注入 PWA 壳。
 *
 * uni-app 编译 H5 不会生成 manifest / sw，也不往 index.html 里塞 PWA meta。
 * 这个脚本在 dist/build/h5 里补上这些文件，并改写 index.html。
 *
 * 用法：node scripts/build-pwa.mjs
 * 前置：先跑 node node_modules/@dcloudio/vite-plugin-uni/bin/uni.js build -p h5
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'dist', 'build', 'h5');
const pwaDir = path.join(root, 'pwa');

if (!fs.existsSync(path.join(out, 'index.html'))) {
  console.error('找不到 H5 产物，先编译：uni build -p h5');
  process.exit(1);
}

for (const f of ['manifest.webmanifest', 'sw.js']) {
  fs.copyFileSync(path.join(pwaDir, f), path.join(out, f));
}

const htmlPath = path.join(out, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

const headNeedle = '<meta charset="UTF-8" />';
const pwaHead = `<!-- PWA: 队员端独立站点 player.bscjs.top，作用域为根 -->
    <link rel="manifest" href="/manifest.webmanifest" />
    <meta name="theme-color" content="#14213D" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="我的排球" />
    <link rel="apple-touch-icon" href="/assets/icon-192.png" />
    ${headNeedle}`;

if (!html.includes('rel="manifest"')) {
  html = html.replace(headNeedle, pwaHead);
}

const swScript = `<script>
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () {
          navigator.serviceWorker.register('/sw.js', { scope: '/' })
            .catch(function (e) { console.warn('[player] SW 注册失败', e); });
        });
      }
    </script>`;

if (!html.includes("register('/sw.js'")) {
  html = html.replace('</body>', `    ${swScript}\n  </body>`);
}

fs.writeFileSync(htmlPath, html, 'utf8');
console.log('PWA 壳注入完成：manifest + sw + meta + 注册脚本');
