# SciFlow 0.5.2 网页看板自部署

这一版把网页看板与 SciFlow 桌面客户端连在一起。可以在网页建课题和任务，配对设备，一键派发 S2 命题拆解，回看交付并填写复核记录。当前网页的执行模板为 S2。三个可选执行方式分别为本机规则、已登录的 Codex CLI、在本机配置的 DeepSeek API。

## 桌面客户端

- Windows x64 下载便携 EXE 并打开，沿用本机 SciFlow 项目。首次连接用左侧“网页设备连接”。
- macOS Apple Silicon 试用包解压出 SciFlow.app，按 macOS 的应用安装方式启动。需要 macOS 13 或更新系统。试用包采用临时签名。
- 首次评估可以用软件自带的桥梁合成数据。正式课题按实际共享范围配对。

## 在本机试跑服务

解压服务端包。安装 Node.js 24 LTS，在解压目录复制 `.env.example` 为 `.env`。首次启动请填写自己的 `SCIFLOW_ADMIN_PASSWORD`，长度为 16–256 个字符。密码只在首次初始化数据库时读取，服务器保存加盐校验值。

```powershell
Copy-Item .env.example .env
# 在编辑器中填入新密码，再运行
node --env-file=.env web/server.mjs
```

打开 `http://127.0.0.1:8787`。如果 `.env` 修改了监听端口，请使用服务启动时显示的地址。初次登录用你设置的工作区密码。服务端使用 Node.js 标准库，无需 npm 安装。

## 部署到你自己的服务器

1. 为网站选一个独立域名，例如 `research.example.com`，并在自己的 HTTPS 反代中配置证书。
2. 复制 `.env.example` 为 `.env`，填密码并设置 `SCIFLOW_PUBLIC_URL=https://你的域名`。如用 Docker，保留模板的宿主监听端口或修改 `SCIFLOW_PUBLISHED_PORT`。
3. 在包内执行 `docker compose up -d --build`。默认向宿主机 `127.0.0.1:8787` 发布容器服务，持久卷保存 SQLite。用现有 Nginx 或 Caddy 将域名反代到该端口。
4. 打开域名登录，在网页执行一次设备测试。浏览器使用 `/api/stream` 读取进度。反代应关闭这一接口的缓冲，读取超时设为至少 60 秒。

也可用 Node.js 24 直接启动，设置 `SCIFLOW_HOST=127.0.0.1` 和对应端口，配置 `SCIFLOW_DATA_DIR` 指向服务账户可写的持久目录。下面是仅供嵌入已有 HTTPS `server` 块的 Nginx 片段，可将端口换成实际端口。

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_read_timeout 70s;
}
location = /api/stream {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_buffering off;
    proxy_read_timeout 70s;
}
```

部署包的启动边界为单个服务实例、一个持久 SQLite 数据库和一个工作区管理员账号。管理员可以建多个课题。浏览器与设备分别认证，设备连接有独立课题、模型和回传范围。后续引入多人账号时，可沿用这些设备和课题 ID。

## 把本机客户端接到看板

1. 打开 SciFlow 0.5.2 桌面客户端，选择已有科研项目或新建一个本机项目。
2. 在网页选课题，在“设备连接”生成配对码。要查看完整结果，选择“允许指定结构化成果”。
3. 在客户端进入“网页设备连接”，填写看板的 HTTPS 地址、配对码、设备名并选择本机项目。本机规则默认可选。若要让网页任务由 Codex CLI 执行，先在本机确认官方 CLI 已登录 ChatGPT，再勾选 Codex CLI。选择 DeepSeek 时使用原有模型连接页配置的本机 Key。
4. 网页和客户端显示相同核对码。在网页按“确认连接”，设备上线。可用“测试连接”核验领单与回执，测试不带科研材料。
5. 网页回到看板，新建 S2 任务，填写题面与范围并选执行方式。要查看完整成果，勾选回传，并确认该设备允许同一范围。云模型任务单独勾选本轮授权。
6. 点“一键派单”。卡片随回执依次显示排队、已领取、运行和待复核。详情页可核对角色、发出及收件时间、回传结果和 SHA-256。完整成果可下载 JSON。研究者填写复核理由后归档，命题证据状态仍为待验证，直到另有实验证据。

保持客户端运行即可接单。“暂停接单”会暂停领取新任务。希望结束运行可在网页取消当前尝试。重新派单会产生新尝试，旧回执可继续查看。指定了设备而它处于离线时，任务留在队列。可以取消该尝试，或新建自动匹配设备的任务。

## 资料、凭据与恢复

- 设备通过出站 HTTPS 连接看板。同一账号系统的 Windows 系统加密或 macOS 钥匙串保护设备凭据。局域网以外部署使用 HTTPS。
- 网页保存已输入的题面和范围。原件和本机模型凭据留在执行设备。仅状态任务只回传子任务与收件状态。本机规则可使用你在配对时选入的本机证据。Codex CLI 或 DeepSeek 只接收当前授权的网页题面、范围及本轮角色输出。
- 临时断线会在本机保存待传回执，下次连接后尝试同步。连接超时后网页把该尝试标为“中断待核对”，保留已收到的记录。核对本机记录后可重新派单。
- 备份建议在服务运行时调用 SQLite 在线备份命令，或停服务后复制完整数据目录。备份应放到持久卷外的独立位置。

```bash
node --env-file=.env web/maintenance.mjs backup ./sciflow-backup.sqlite
```

使用容器时可在容器内生成备份并复制到宿主机。若使用了默认只读容器根目录，将临时备份写入 `/tmp`。

```bash
docker compose exec board node web/maintenance.mjs backup /tmp/sciflow-backup.sqlite
docker compose cp board:/tmp/sciflow-backup.sqlite ./sciflow-backup.sqlite
```

若需恢复，将服务停在维护窗口，备份当前完整数据目录，再用已验证的备份建立新的数据目录并复核课题、任务、设备和回执。旧数据库和备份均应按科研资料分权保管。

## 验收基线

可用一条合成桥梁风振题面验证。需在网页看到任务转为待复核、执行设备已领取、角色交接能按消息 ID 核对，并能打开完整成果。测试一个“仅状态”任务后，在执行设备的“本机运行记录”打开原成果。部署包内 `.env.example` 是参数模板，请使用你自己的账号密码、域名和数据目录。
