export type Attachment = {
  kind: "image" | "file";
  path?: string;
  remoteUrl?: string;
  encryptedQueryParam?: string;
  aesKey?: string;
  mimeType?: string;
  filename?: string;
};

export type InboundEvent = {
  senderId: string;
  messageId: string;
  sessionKey: string;
  text?: string;
  attachments: Attachment[];
  contextToken?: string;
  timestamp: number;
  quotedText?: string;
};

export type CodexResponse = {
  conversationId: string;
  replyText: string;
  artifacts: Array<{
    kind: "image" | "file";
    path: string;
    displayName?: string;
  }>;
};

export type CodexThreadSummary = {
  id: string;
  title: string;
  cwd: string;
  updatedAt: number;
};

export type WeixinOutboundMessage =
  | { kind: "text"; to: string; text: string; contextToken: string }
  | { kind: "image"; to: string; path: string; displayName?: string; contextToken: string }
  | { kind: "file"; to: string; path: string; displayName?: string; contextToken: string };

export type HealthStatus = {
  ok: boolean;
  detail: string;
};

export type Authorizer = {
  isAllowedSender(senderId: string): boolean;
};

export type SessionRouter = {
  resolveConversationId(senderId: string): string;
  resetConversationId(senderId: string): string;
  createConversationId(senderId: string): string;
  switchConversationId(senderId: string, conversationId: string): string | null;
  getCurrentConversationId(senderId: string): string;
  listConversationIds(senderId: string): string[];
  setCurrentConversationId(senderId: string, conversationId: string): string;
};

export type StateStore = {
  hasProcessed(messageId: string): Promise<boolean>;
  markProcessed(messageId: string): Promise<void>;
  loadSyncCursor?(): Promise<string>;
  saveSyncCursor?(cursor: string): Promise<void>;
  loadConversationId?(senderId: string): Promise<string>;
  saveConversationId?(senderId: string, conversationId: string): Promise<void>;
};

export type CodexClient = {
  respond(input: { conversationId: string; event: InboundEvent }): Promise<CodexResponse>;
  checkHealth(): Promise<HealthStatus>;
  listThreads(): Promise<CodexThreadSummary[]>;
  createThread(): Promise<string>;
  resumeThread(threadId: string): Promise<string>;
  stopThread(threadId: string): Promise<boolean>;
};

export type WeixinClient = {
  sendMessages(messages: WeixinOutboundMessage[]): Promise<void>;
  checkHealth(): Promise<HealthStatus>;
};
