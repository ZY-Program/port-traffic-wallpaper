# Netstat

Windows x64 本机流量壁纸，可直接从磁盘或 Wallpaper Engine 打开。前端用 TypeScript 与 Canvas 2D，助手用 .NET 8。默认运行标准模式。

[从 MVP 读 Git 历史](docs/history.md) · [行为验收与回归](tests/README.md) · [本地工具](scripts/README.md) · [协议和采集生命周期](helper/README.md)

## 运行发布包

1. 完整解压 `Netstat-win-x64-*.zip` 到新目录，保留旧目录和个人配置。双击解压目录中的 `start-helper.bat`，标准模式使用普通权限。包内自带 Windows x64 运行时。
2. 打开 `wallpaper/index.html`，或在 Wallpaper Engine 创建 Web 项目选择该文件，保留同目录的 `project.json` 和 `assets`。左下角显示 LIVE、网卡名和收发速度。断开后显示 OFFLINE，恢复助手后自动重连。
3. 悬停看范围和速率。前两层各有 32 行，每行依次覆盖 2048、64 个本地端口。再点到 64 行的单端口层。点击端口查看进程和连接，右键或 Esc 逐级返回。青色接收向右，紫色发送向左。悬停单端口时上半接收、下半发送。
4. 标准模式的网卡总量来自计数器，悬停速率按活动数估算。需要端口实测、包速率和进程归属时再点右下角开关并确认 Windows UAC。收到采集首帧后显示 ETW LIVE。关闭开关恢复标准模式，Ctrl+C 停止助手。

**如何读端口详情**　标准模式显示 `ESTIMATED`，TCP 和 UDP 是实际计数，逐端口速率和进程数未测量时显示 `—`。同一端口重复绑定不会让光带成倍变亮。开启 ETW 后，只有实际收发的方向才会产生新光波。若只剩绑定且本次没有包和进程详情，会显示 `IDLE` 和实测零值。旧模式的光波在约 0.42 秒内淡出。

## 旧配置与并行运行

启动前把旧版 `config/helper-config.json` **复制**到解压目录的 `helper/config/`。开发时使用仓库中的 [config/helper-config.json](config/helper-config.json)。助手先找工作目录下的 `config/helper-config.json`、`helper-config.json`，再按相同顺序找程序目录。读取失败会报告并使用默认值，原文件不改写。历史日志和旧进程不参与迁移。

| 设置 | 默认值 | 含义 |
| --- | --- | --- |
| adapterId | null | 自动选卡，或以 ID、名称、描述固定。见 [本机网卡列表](http://127.0.0.1:17391/adapters)。 |
| sampleIntervalMs | 100 | 有效范围 100–5000 毫秒 |
| port | 17391 | 标准助手，允许 1024–65535 |
| enhancedPort | 17392 | 可选的增强采集器，须与主端口不同 |

已有旧助手运行时可用 `start-helper.bat --port 17491 --enhanced-port 17492`，并在新页面地址末尾加 `?ws=ws://127.0.0.1:17491/metrics`。不要把两套助手指向相同端口。默认 WebSocket 为 `ws://127.0.0.1:17391/metrics`。保留旧帧字段和字节每秒速率，新增采样间隔。增强启停只接受 POST。文件页来源可能显示为 null，只使用可信页面。

## 从源码复验

需要 Windows x64、Git、Node 24、.NET 8 SDK 和 Chromium 系浏览器。已有全局工具可直接运行 `npm ci`。也可用下列本地安装入口。项目优先使用自己的 .tools。Node 22.11 的测试入口显式启用了 TypeScript 类型剥离。

```powershell
.\scripts\setup-local-tools.ps1
.\scripts\verify.ps1
# 可选的旧版差分，指定可信源码目录
.\scripts\verify.ps1 -LegacyRoot D:/Projects4Job/Firewall-Wallpaper
```

开发时分别运行根目录的 `start-helper.bat` 和 `start-dev.bat`，打开 [本地开发页](http://127.0.0.1:5173)。也保留 `scripts/start-helper.ps1`、`scripts/dev-wallpaper.ps1` 和 npm 脚本。快速构建用 `scripts/build-local.ps1`，网页输出到 `dist/wallpaper`。完整门禁运行分层测试并打包、解压、验证产物。通过后才发布到 `artifacts/releases/<提交及运行编号>/`，包含 ZIP 和 SHA-256。要指定浏览器可设置 `NETSTAT_BROWSER`。

[Windows CI](.github/workflows/windows.yml) 在 push、PR 或手动触发时调用同一门禁。常规检查用合成数据和本地标准助手，不请求提升权限。旧版差分与 [历史审计](scripts/check-history.mjs) 分开执行。

## 按状态归属找代码

| 边界 | 唯一写入方及其职责 |
| --- | --- |
| [标准采样](helper/Sampling/README.md) / [增强采集](helper/Etw/README.md) | StandardSampler 持有网卡差分窗口，FlowWindow 交换事件计数。ModeControl 持有一次启动请求，Feed 为每个客户端保留最新帧。 |
| [连接和指标](src/metrics/README.md) | 连接层拥有套接字和定时器，状态层发布整帧并做平滑。渲染层不回写指标。 |
| [导航](src/navigation.ts) / [动效](src/motion/README.md) / [画布](src/canvas/README.md) | 导航持有范围栈、悬停和详情转场，动效持有粒子及光波，画布只读取当前图层。 |
| [详情](src/detail/README.md) / [开关](src/enhanced/README.md) | 面板按当前快照和端口显示，开关只持有待确认请求。页面在挂起时统一释放。 |

## 可选现场验证

`npm run helper:selftest:etw` 只验证端点归属。已构建 Release 助手和壁纸后，可用 `scripts/verify-etw-download.ps1 --help` 查看真实下载检查。执行 `npm run verify:etw` 会申请 UAC、启动独立助手和浏览器，逐个尝试 HTTPS 下载源，每次最多约 100 MiB。默认汇总写入 `artifacts/etw`。提供 `--exe` 和 `--wallpaper` 可改为验证解压版。仅当 URL 含 `?debug=1` 时暴露 `window.__firewallWallpaperDebug.snapshot()`，其中可能包含本机连接信息，分享前请脱敏。
