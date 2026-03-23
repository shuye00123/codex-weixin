import { createAuthorizer } from "./authorizer.ts";
import { CodexBackendClient } from "./codex-backend-client.ts";
import type { AppConfig } from "./config.ts";
import { CodexHttpClient } from "./codex-http-client.ts";
import { cleanupMaterializedAttachments, materializeInboundAttachments } from "./media-ingress.ts";
import { createOrchestrator } from "./orchestrator.ts";
import { createSessionRouter } from "./session-router.ts";
import { createFileStateStore } from "./state-store.ts";
import { WeixinClient } from "./weixin-client.ts";

const RETRY_DELAY_MS = 2_000;

export class CodexWechatRuntime {
  constructor(private readonly config: AppConfig) {}

  async run(): Promise<void> {
    const stateStore = createFileStateStore({ rootDir: this.config.service.stateDir });
    const sessionRouter = createSessionRouter();
    const codexClient = new CodexBackendClient(this.config.codex, (config) => new CodexHttpClient(config));
    const weixinClient = new WeixinClient(this.config.weixin);
    const orchestrator = createOrchestrator({
      authorizer: createAuthorizer(this.config.weixin.allowedSenderIds),
      sessionRouter,
      stateStore,
      codexClient,
      weixinClient,
    });

    let cursor = await stateStore.loadSyncCursor();
    while (true) {
      try {
        const batch = await weixinClient.poll(cursor);
        cursor = batch.nextCursor;
        await stateStore.saveSyncCursor(cursor);
        for (const message of batch.messages) {
          const attachments = await materializeInboundAttachments({
            tempDir: this.config.service.tempDir,
            attachments: message.attachments,
          });
          message.attachments = attachments;
          try {
            await orchestrator.handleEvent(message);
          } finally {
            await cleanupMaterializedAttachments({
              tempDir: this.config.service.tempDir,
              attachments,
            });
          }
        }
      } catch (error) {
        console.error(`[codex-wechat] runtime loop error: ${error instanceof Error ? error.message : String(error)}`);
        await sleep(RETRY_DELAY_MS);
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
