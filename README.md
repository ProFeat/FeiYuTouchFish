# 肥鱼今天吃什么

在 DeepSeek Harness 里用指定贴吧的对话样本聊天。仅提供 DSH 原生插件，复用相邻项目 workerTouchFish 的 TypeScript 数据服务。构建时需要两个项目保持当前相对位置，打包后的插件不依赖 VS Code。

## 本机运行

首次安装运行 `npm ci`，修改代码后运行 `npm test`。项目自带开发用的 Node 24 和 DSH 0.4.0-rc.1。已经构建时可直接用 `npm run dsh` 启动，临时补丁会随本次启动加载，模型由 DSH 配置。

真实读取需要本人有权使用的贴吧登录凭据。已有 `FEIYU_BDUSS` 环境变量时直接启动。也可在自己的 PowerShell 中执行以下命令，在本地隐藏输入框输入单独的 BDUSS 值。不要发到聊天、写进仓库或粘贴完整 Cookie。

```powershell
$credential = Read-Host 'BDUSS' -AsSecureString
try {
    $env:FEIYU_BDUSS = [System.Net.NetworkCredential]::new('', $credential).Password
    npm run dsh
} finally {
    Remove-Item Env:FEIYU_BDUSS -ErrorAction SilentlyContinue
    $credential.Dispose()
}
```

环境变量可被 DSH 和继承环境的子进程读取，仅在信任的本地环境使用。贴吧接口可能受登录状态或平台限制影响。帖子摘录会进入 DSH 会话，可能由配置的模型服务处理并保存在会话历史中。

## 试聊

> 先用 tieba_context 读一下星穹铁道内鬼吧，看看大家怎么接梗。接下来跟我用这个吧的语气聊。看到没证实的消息就说是传闻。

> 他们说的“未来可期”是在夸人还是调侃？结合楼中楼举例，附上原帖和楼层。

> 再读一批，看看有没人持相反意见。

工具按吧名分开缓存，单次从两页列表中选最多 3 帖，每帖读取第一页及最多一组楼中楼。保留每段前 220 个字符，不识别图片。`topic` 在采样范围内匹配关键词，`refresh` 请求再采样。5 分钟内命中时复用结果。每个吧最多保留 100 帖，共 10 个吧，重启清空。这是提供给模型的上下文，不会训练模型。重复短语按不同帖子计数，不能代表全吧共识。

需要核对时可让 DSH 用 `tieba_list` 查标题、`tieba_read` 按页读楼层、`tieba_replies` 按页读楼中楼。`npm test` 使用模拟响应，无需账号。