# 从 MVP 读到完整交付

这个仓库只有一个根。参考工程是 Firewall-Wallpaper 的本地工作区，基准提交为 `11875ab`。参考时保留了工作区里详情去重描边的效果，并把两个写死路径的启动器改成了相对路径。没有把参考仓库的提交、运行记录、截图或缓存导入本仓库。

## 三种读法

```powershell
git log --first-parent --reverse --oneline main
git log --graph --all --decorate --format="%h %d %an | %s"
git log --reverse --no-merges --oneline 485324c^1..485324c^2
```

第一条看集成顺序。第二条看真实分叉、负责人和合流。第三条只看动效分支贡献的发射预算、对象池和跨层迁移。名称中的 Codex 是分工角色，邮箱使用保留的 .invalid 域。分支开发时各有自己的工作树，收尾后只保留分支和合并节点。

| 里程碑 | 到这里能验证什么 |
| --- | --- |
| `mvp` · `391c2f5` | 用已有助手在浏览器画出第一条数据链路，离线时清空。只需前端依赖，先验证 0、2047、2048、65535 的分组。 |
| `e22a4eb`、`3f133a4` | 固定三级端口范围和消息结构，绘制、采样可以各自验证。 |
| `917f996`、`ccb8a7f` | 把已测试的组件接到运行入口。切换视图时保持在途动效，随后接入详情和增强控件。 |
| `standard` · `dcdcfd6` | 自己的本机助手服务多个页面，可直接打开磁盘壁纸。 |
| `enhanced` · `7155064` | 用户可发起增强采集，切换受首帧确认约束。后续 `282c23c` 再修正同用户权限和连接超时。 |
| `3654b67`、`4e2da22` | 验收解压后的 ZIP，随后由 Windows CI 调用同一入口。后续修复可从回归用例追到具体原因。 |

早期提交只需通过当时的检查。重放最小切片时可在新目录执行以下命令，用 Node 24 运行，开发页默认连接本机 17391 的已有助手。

```powershell
git worktree add --detach ../Netstat-mvp mvp
Set-Location ../Netstat-mvp
npm ci
npm test
npm run build
npm run dev
```

## 并行分工与交接

| 分支 | 分叉点 | 分支末端 → 合并 | 单独验证的内容 |
| --- | --- | --- | --- |
| agent/metrics | e22a4eb | 5ae2e06 → 15289ab | 旧帧、过期、重连 |
| agent/canvas | e22a4eb | 4babb0b → 844ea8b | 像素边界、光迹、过渡图层 |
| agent/motion | e22a4eb | 80f608f → 485324c | 发射、复用、迁移 |
| agent/detail | e22a4eb | bd12054 → fa8fbdb | 进程详情、开关确认 |
| agent/sampling | 3f133a4 | ed2be87 → 8a67ea2 | 网卡差分、TCP/UDP 快照 |
| agent/etw | 3f133a4 | 47e7184 → 0f8a11b | 地址归属、计量窗口、会话释放 |
| agent/acceptance | 3f133a4 | e9ac2e9 → 8be71b7 | 独立浏览器和像素判据 |
| agent/delivery | 15289ab | ea1eaa8 → 00782b8 | 启动器和安装恢复 |
| agent/differential | 8a67ea2 | 2c310d2 → 9fa1e22 | 旧版模块与合成帧重放 |
| agent/diagnostic | 8a67ea2 | 53ee784 → a31b51d | 调试探针和下载验证程序 |

在具有完整历史和标签的检出中运行 `node scripts/check-history.mjs`。它从合并提交的两个父节点重新计算分叉点与贡献数，检查根、标签顺序和各主题分支的归属。产品 CI 可在浅检出里运行，历史审计单独执行。

交接时先对照会话状态、分支末端和未提交文件。指令丢失、上游中断、只留草稿都记作待核实。先保全工作树再重跑相应层，确认 `git merge-base --is-ancestor <分支> main` 成功，并在集成后的产物上重测。此次有追加消息未送达，配置由主线在 `7e4d90b` 落地，HUD 和页面装配由主线完成。分支合并与可运行入口分开记录。

## 录屏反馈与四条并行分支

四条分支都从 `v1.0.0`（`f6dca7c`）分出，每条只有一个普通提交。主线用 `--no-ff` 保留合并节点。运行 `node scripts/check-history.mjs` 会核对各自的分叉点、提交数和合入关系。可用 `git log --graph --format="%h %an %s" v1.0.0..main` 单看本轮历史。

| 分支 | 提交 → 合并 | 如何验证 |
| --- | --- | --- |
| agent/detail-source | 208e0c4 → 135e273 | 未测值、ETW 空闲值和离线状态各有独立预期 |
| agent/light-balance | ca9373c → 3e99519 | 144 Hz 首帧可见，悬停和图层透明度仍有效 |
| agent/traffic-balance | e71127b → 15d4f6b | 5353 的 32 个 UDP 绑定、单包、跨模式淡出和 4K 满载 |
| agent/contrast-check | 84ae109 → 0f1c0e9 | 浏览器在合并后的产物上测波峰、覆盖率、空闲及单包方向 |

回退时先检查浏览器验收分支对三个功能的预期。部署可直接使用上一个完整解压目录。

## 单项回退

先看 `git show <提交>` 和 `git log --ancestry-path <提交>..main`。在修复分支用 `git revert <普通提交>` 生成逆向提交。已经有调用者时按依赖倒序处理，或先改调用者。需要撤回整个合并时确认第一父节点是主线，再用 `git revert -m 1 <合并提交>`。回退后重跑对应测试和完整门禁。部署回退只需关闭当前助手，改用上一个解压目录和原配置。
