# SLDataAPI 2.6.5 模块化适配

对照上游：

- [DNTOF/SLDataAPI](https://github.com/DNTOF/SLDataAPI) `main`（`78baf68`，`v2.6.5-preview2_MEGAPATCH`）
- [DNTOF/EchoExpress](https://github.com/DNTOF/EchoExpress) `main`（`91ed568`）
- [DNTOF/HitINF](https://github.com/DNTOF/HitINF) `main`（`38b97bd`）

SCP:SL 14.x 继续使用 SLDataAPI 2.6.4 Profundis。本平台同时兼容 2.6.4 与 2.6.5。

## 模块与伴随插件

2.6.5 核心是 `SLDataAPI.dll`。下列能力未加载时，对应端点返回 HTTP 503，JSON 为：

```json
{"success":false,"message":"...","code":"module_not_loaded","data":{"code":"module_not_loaded","module":"...","endpoint":"..."}}
```

WebSocket `call` 失败信封同样带 `status: 503` 与 `code: "module_not_loaded"`。

弱 `verify_token` 的 fail-closed 也返回 503，但 `code` 不是 `module_not_loaded`。平台只在该错误码出现时提示安装模块。

| 路径 | 负责组件 |
| --- | --- |
| `/control/map/*` | Map |
| `/control/reports` | Reports |
| `/control/plugins/slplayer` | SlPlayer |
| `/control/admin/display` | DisplayKit |
| `/control/files/*`、`/control/danger/*`（文件 / 终端 / 审计 / 插件） | DangerZone |
| `/control/whoami` | 核心 |
| `/control/danger/replays/*` | Replay（仍受 DangerZone 门控） |
| `GET /get_hitbox_stats` | HitINF |
| 语音口 `/ws`、`/status` | EchoExpress |

`/control/danger/recordings/*` 在 2.6.5 即使加载了 DangerZone 也返回 404 `not_found`。

没有公开的 `/api/info`、`/api/status`、`/api/modules`。平台按实际请求结果缓存每台服务器的模块状态，并显示在仪表盘「API 健康度」。

## 兼容 2.6.4

- 2.6.4 不会返回 `module_not_loaded`，界面继续使用原来的 404 说明。
- `GET /get_hitbox_stats` 在更早服务器上仍是 404。
- 录音时间轴找不到时仍按 `recording_not_found` 处理。
- 未填写 `voiceAccessToken` 时，语音口继续注入 API Key。

## EchoExpress 与 HitINF

- 语音：后端代理连接游戏服语音口。优先使用该服务器保存的 EchoExpress `access_token`，否则回退 API Key。请求头同时带 `Authorization: Bearer`、`X-DNTOF-Voice-Key` 与 `X-SLDataAPI-Key`。
- 录音列表：先请求旧的 `POST /control/danger/recordings/list`。2.6.5 返回 404，或 DangerZone 未加载返回 503 时，改读 `GET /plugins/echoexpress/catalog`。该目录形状与旧 list 兼容。时间轴、下载、stream 目前没有 EchoExpress HTTP 路由，页面给出迁移说明。
- 命中统计：`/get_sl_data.hitbox_summary` 仅在 HitINF 桥接成功时出现。`GET /get_hitbox_stats` 在 HitINF 未加载时为 503 `module_not_loaded`。
