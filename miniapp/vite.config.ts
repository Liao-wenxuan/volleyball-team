import { defineConfig } from "vite";
import uni from "@dcloudio/vite-plugin-uni";

// 队员端 H5 独立部署在 player.bscjs.top 根路径，与教练端 vb.bscjs.top 完全隔离。
// vite 的 base 决定 index.html 里 <script>/<link> 的前缀；
// manifest.json 的 h5.router.base 决定 SPA 路由前缀。两处必须一致。
// 用独立子域而不是子路径：API 由 Caddy 在同域下反代 /api/*，前端零 CORS。
// 编译小程序时这段配置不生效（uni 插件自己处理）。
export default defineConfig({
  base: "/",
  plugins: [uni()],
});
