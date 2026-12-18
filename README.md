<p align="center">
  <img src="web/public/zc-logo.png" alt="zc-blog logo" width="88" />
</p>

<h1 align="center">zc-blog</h1>

<p align="center">
  基于开源项目 <a href="https://github.com/usememos/memos">usememos/memos</a> 深度定制的自托管个人博客系统。<br />
  兼具传统博客的目录归档与三栏阅读体验、音频联动开场动效、全站背景音乐、原生访客阅读量统计与 48 国语言一键切换。
</p>

<p align="center">
  <a href="https://blog.gsyun.cloud">在线站点</a> ·
  <a href="#核心功能定制">核心功能</a> ·
  <a href="#本地开发与构建">本地开发</a> ·
  <a href="#服务器部署参考">部署指南</a> ·
  <a href="#同步官方上游更新">上游同步</a>
</p>

---

## 核心功能定制

### 1. 传统目录型博客布局与阅读体验
- **多级文件夹目录树**：基于 `#目录/子目录` 自动构建带纵向引导线的多级文件夹树（[CategoryTreeSection.tsx](web/src/components/AppSidebar/CategoryTreeSection.tsx)），点击父目录支持 CEL 级联筛选所有子目录文章。
- **可收放桌面侧边栏**：桌面端支持一键展开/收起侧边栏（快捷键 `Ctrl + \` / `Cmd + \`），各侧边栏模块支持独立折叠并持久化状态。
- **日志归档与时间轴**：侧边栏内置「年份 → 月份」折叠归档树（[ArchiveLogsSection.tsx](web/src/components/AppSidebar/ArchiveLogsSection.tsx)），并提供独立的 `/archives` 归档时间轴页面（[Archives.tsx](web/src/pages/Archives.tsx)）。
- **博客卡片 / 动态流双模式**：首页顶部提供横向目录栏（[BlogCategoryBar.tsx](web/src/components/BlogCategoryBar.tsx)）与博客摘要卡片（[BlogPostCard.tsx](web/src/components/BlogPostCard.tsx)，含目录面包屑、发布日期、预计阅读时长、阅读量、摘要与封面图），也可随时切换回原版全文动态流。
- **三栏沉浸式文章详情页**：文章页（[MemoDetail.tsx](web/src/pages/MemoDetail.tsx)）内置目录面包屑、阅读量展示、文末上下篇导航卡片，以及右侧可收放的粘性文章目录（TOC）。
- **编辑器可视化归档**：写作工具栏新增目录选择器（[CategoryPickerMenu.tsx](web/src/components/MemoEditor/edit/Toolbar/CategoryPickerMenu.tsx)），支持勾选已有目录或快速新建多级目录。

### 2. 音频联动开场动效 & 全站背景音乐
- **三套实时 Canvas 声景动效**（[OpeningEffect](web/src/components/OpeningEffect)）：
  - **极光流体声景（Aurora Silk）**
  - **星尘思绪引力场（Thought Constellation）**
  - **水墨声波山峦（Zen Ink Soundscape）**
  - 支持后台热切换风格、自动适配浅色/深色/纸张主题，并支持「首页氛围横幅」与「首屏进入帷幕」两种呈现模式。
- **全站不间断悬浮音乐播放器**（[BgmPlayer](web/src/components/BgmPlayer) + [AudioEngineContext.tsx](web/src/contexts/AudioEngineContext.tsx)）：
  - 36 柱环形实时频谱可视化、平滑对数淡入、浏览器自动播放策略无感解锁、跨路由切换不中断播放，支持随机/顺序/单曲循环与歌单检索。
- **后台可视化管理**：在 **「设置 → 氛围与音乐」**（[AmbienceSection.tsx](web/src/components/Settings/AmbienceSection.tsx)）支持直传音频文件与添加外链 URL；后端通过扩展 `GeneralSetting` Proto 与 `fileserver` 白名单实现，**无需修改数据库表结构**。

### 3. 原生访客量（PV/UV）与文章阅读量统计
- **零第三方依赖、防 AdBlock 拦截**：后端内置轻量统计服务（[server/analytics/analytics.go](server/analytics/analytics.go)），提供 `GET /analytics/summary` 与 `POST /analytics/visit` 同域接口，并已在 Service Worker 中排除缓存。
- **隐私脱敏与防刷去重**：自动解析反向代理真实 IP（`clientip`），以加盐 `SHA-256` 哈希统计独立访客（不落盘原始 IP）；内置常见爬虫过滤、同一访客 10 分钟冷却去重、真实 Memo UID 校验及原子文件落盘（`<dataDir>/blog_analytics.json`）。
- **全站与单篇展示**：侧边栏底部展示「总访问 / 总访客 / 今日」统计卡片（[SiteVisitorStats.tsx](web/src/components/AppSidebar/SiteVisitorStats.tsx)），首页文章卡片与详情页同步展示单篇文章阅读次数。

### 4. 全站前端国际化（i18n）
- **一键语言切换器**：桌面侧边栏顶栏与移动端顶栏均提供 🌐 快速切换菜单（[QuickLocaleSwitcher.tsx](web/src/components/AppSidebar/QuickLocaleSwitcher.tsx)），未登录访客也可直接切换并持久化到本地，已登录用户同步保存至账号设置。
- **全量语言包与本地化细节**：全部 48 份语言包同步维护，归档月份自动使用 `Intl.DateTimeFormat` 按当前语言渲染，开场打字机标语随界面语言实时切换，并完整支持 RTL 布局。

---

## 主要定制目录速览

| 路径 | 说明 |
| :--- | :--- |
| `proto/api/instance_service.proto`, `proto/store/instance_setting.proto` | 扩展 `GeneralSetting` 的 BGM 与开场动效配置结构 |
| `core/instancesetting/` | 新增 BGM 与开场动效配置转换、校验及单元测试 |
| `server/fileserver/fileserver.go` | BGM 音频与封面附件公开流式访问白名单 |
| `server/analytics/` | 原生 PV/UV 与单篇文章阅读量统计服务及单元测试 |
| `web/src/components/OpeningEffect/` | 三套实时 Canvas 音频联动开场动效渲染器 |
| `web/src/components/BgmPlayer/`, `web/src/contexts/AudioEngineContext.tsx` | 跨路由悬浮环形频谱播放器与 Web Audio 引擎 |
| `web/src/components/Settings/AmbienceSection.tsx` | 后台「氛围与音乐」管理面板 |
| `web/src/components/AppSidebar/` | 目录树、归档日志树、访客统计卡片、一键语言切换器 |
| `web/src/components/BlogCategoryBar.tsx`, `BlogPostCard.tsx`, `web/src/pages/Archives.tsx` | 横向分类栏、博客摘要卡片与归档时间轴 |
| `web/src/hooks/useBlogAnalytics.ts` | 前端访客上报与阅读量查询 Hook |

---

## 本地开发与构建

环境要求：Go `1.27+`、Node.js `22/24`、`pnpm`。

### 本地开发

```bash
# 1. 启动后端（默认监听 :8081）
go run -buildvcs=true ./cmd/memos --port 8081

# 2. 启动前端开发服务器（监听 :3001，自动代理 API、文件与 /analytics 到 :8081）
cd web
pnpm install
pnpm dev
```

### 运行测试与检查

```bash
# 后端测试
go test -v ./core/instancesetting/... ./server/analytics/... ./server/fileserver/...

# 前端类型检查、单测与国际化资源校验
cd web
pnpm exec tsc --noEmit --skipLibCheck
pnpm test
```

### 生产打包（嵌入前端到单个 Go 二进制）

```bash
# 1. 构建前端静态资源到 server/frontend/dist
cd web && pnpm release && cd ..

# 2. 交叉编译 Linux amd64 单文件二进制
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o ./memos ./cmd/memos
```

---

## 服务器部署参考

编译后的单文件可直接通过 `systemd` + Nginx 反向代理运行：

```bash
./memos \
  --addr 127.0.0.1 \
  --port 5230 \
  --data /var/lib/memos \
  --driver sqlite \
  --instance-url https://your-domain.com
```

Nginx 反向代理建议要点：
- 传递 `X-Real-IP` 与 `X-Forwarded-For` 请求头（供访客统计与限流识别真实客户端 IP）；
- 调大 `client_max_body_size`（如 `128m`）以便后台直接上传音频与附件；
- 对 `/api/sse` 与 `/file/`、`/bgm/` 关闭代理缓冲（`proxy_buffering off`），保证实时更新与音频分段拖拽（HTTP 206 Range）流畅。

---

## 同步官方上游更新

本仓库保留了完整的 Git Fork 历史，可通过以下命令随时合并官方 `usememos/memos` 的最新更新：

```bash
# 如尚未添加 upstream 远程
git remote add upstream https://github.com/usememos/memos.git

# 拉取并合并官方 main 分支
git fetch upstream
git merge upstream/main
git push origin main
```

也可以直接在 GitHub 仓库页面点击 **Sync fork → Update branch** 同步上游提交。

---

## 开源协议

基于 [usememos/memos](https://github.com/usememos/memos) 二次开发，遵循 [MIT License](LICENSE)。
