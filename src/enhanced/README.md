# 增强模式开关

`attachEnhanced(root, wsUrl)` 挂载控制器。把最新的助手状态传给 `update(enhanced)`，页面销毁时调用 `dispose()`。助手状态决定开关位置，只有 starting 和 live 视为开启。状态缺失或断线时交给控制器 unavailable，禁用按钮并取消未完成的请求。

点击才会向本地助手发送一次 POST，路径为 `/enhanced/start` 或 `/enhanced/stop`。等待助手状态变化期间不重复发送。HTTP 成功但没有指标确认时，10 秒后允许人工重试。中断等待不能撤回助手已经接收的操作，重连后以新快照为准。标签 RETRY 表示请求出错或未确认，悬停可查看原因。

`node --test tests/enhanced.test.mjs` 使用替身请求和可控时钟验证启动、停止竞态、超时、断开和重试，不启动实际采集。
