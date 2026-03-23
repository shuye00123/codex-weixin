# codex-wechat

`codex-wechat` bridges the Weixin HTTP bot protocol to a local Codex backend.

## Scope

Current package scope:

- QR-code login and local account persistence
- Weixin polling via `getupdates`
- in-chat `/help`, `/ping`, `/reset`, and `/codex ...` commands
- text replies with chunking
- inbound image/file materialization
- outbound image/file upload
- sender allowlist
- Codex backend via `http` or local `rpc`

## Config

Copy [`config.example.json`](/C:/Users/shuye/openclaw/packages/codex-wechat/config.example.json) to:

- `%USERPROFILE%\\.codex-wechat\\config.json`

Key fields:

- `weixin.botToken`: optional explicit bot token override
- `weixin.accountId`: optional saved account selector
- `weixin.qrBotType`: QR login bot type, default `3`
- `weixin.allowedSenderIds`: sender allowlist
- `codex.transport`: `http` or `rpc`
- `codex.baseUrl`: used by `http` mode
- `codex.spawnCommand`: used by `rpc` mode, usually `codex`

## Commands

From [`packages/codex-wechat`](/C:/Users/shuye/openclaw/packages/codex-wechat):

```powershell
npm run login
npm run accounts
npm run status
npm run doctor
npm run run
```

Inside Weixin chat, the bridge currently supports:

```text
/help
/ping
/reset
/codex where
/codex new
/codex threads
/codex switch <threadId>
/codex resume <threadId>
/codex stop
/codex help
```

`/help` shows the full command list, including the top-level bridge commands and all `/codex` subcommands.

`/codex threads` now lists the visible native Codex threads exposed by the local `codex app-server`.

`/codex resume <threadId>` and `/codex switch <threadId>` bind the current Weixin sender to that native Codex thread.

`login` prints a QR code in the terminal, waits for Weixin confirmation, then stores the resulting account JSON under:

```text
%USERPROFILE%\.codex-wechat\accounts\<account-id>.json
```

You can override the config path with:

```powershell
$env:CODEX_WECHAT_CONFIG="C:\path\to\config.json"
```

## Doctor behavior

`doctor` checks:

- Weixin API reachability
- Codex backend health

In `http` mode it probes the configured HTTP endpoint.

In `rpc` mode it tries to start `codex app-server` through `codex.spawnCommand`.

## Notes

- `image_item.aeskey` is normalized from hex to base64 to match the Weixin plugin behavior.
- Inbound encrypted media is downloaded from the Weixin CDN and decrypted locally before being forwarded to Codex.
- If `weixin.botToken` is empty, the runtime resolves credentials from the saved account store.
- The runtime is still single-process and FIFO per poll loop; it is aimed at personal local use first.
