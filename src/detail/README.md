# 本地端口详情

调用 `attachDetails(root)` 创建面板。导航持有选中端口与过渡时间。面板通过 `update(state, port, visibility)` 读取 `connected`、`dataSource` 和 `activePorts`。来源、端口和数组都未变时只调整透明度。关闭面板清除旧记录，卸载调用 `dispose()`。

- 标准模式标为 `ESTIMATED`。动效来自估算，面板保留 TCP 和 UDP 计数。助手无法测得的逐端口速率、包速率与进程数显示为 `—`。
- 增强模式标为 `ETW`。只有当前快照已切换到 ETW 才展示实测值。端口仍有绑定但本次采样没有收发、也没有连接详情时显示 `IDLE`。保留的进程和连接仍按原表展示。
- 断线时标为 `OFFLINE`，隐藏旧统计与进程信息。重新连接后以新快照为准。

连接只按匹配的 **本地** 端口汇总，以 PID 和进程名共同分组，两层都按 RX + TX 降序排列。速率单位为字节每秒，按 1024 进位。IPv6 地址用方括号分隔端口。所有助手提供的名称和地址作为文本显示。

`node --experimental-strip-types --test tests/detail.test.mjs` 验证来源切换、空闲与离线、跨端口污染、同名进程、相同 PID 的不同进程名、输入不可变、地址边界和单位精度。
