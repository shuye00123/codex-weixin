export function createSessionRouter() {
  const currentConversationIdBySender = new Map<string, string>();
  const conversationIdsBySender = new Map<string, string[]>();

  function rememberConversation(senderId: string, conversationId: string): string {
    const known = conversationIdsBySender.get(senderId) || [];
    if (!known.includes(conversationId)) {
      known.push(conversationId);
      conversationIdsBySender.set(senderId, known);
    }
    currentConversationIdBySender.set(senderId, conversationId);
    return conversationId;
  }

  return {
    resolveConversationId(senderId: string): string {
      const normalized = senderId.trim();
      const existing = currentConversationIdBySender.get(normalized);
      if (existing) {
        return existing;
      }
      const created = `wechat:${normalized}`;
      return rememberConversation(normalized, created);
    },

    resetConversationId(senderId: string): string {
      const normalized = senderId.trim();
      const created = `wechat:${normalized}:${Date.now().toString(36)}`;
      return rememberConversation(normalized, created);
    },

    createConversationId(senderId: string): string {
      const normalized = senderId.trim();
      const created = `wechat:${normalized}:${Date.now().toString(36)}`;
      return rememberConversation(normalized, created);
    },

    setCurrentConversationId(senderId: string, conversationId: string): string {
      const normalized = senderId.trim();
      return rememberConversation(normalized, conversationId.trim());
    },

    switchConversationId(senderId: string, conversationId: string): string | null {
      const normalized = senderId.trim();
      const target = conversationId.trim();
      const known = conversationIdsBySender.get(normalized) || [];
      if (!known.includes(target)) {
        return null;
      }
      currentConversationIdBySender.set(normalized, target);
      return target;
    },

    getCurrentConversationId(senderId: string): string {
      return this.resolveConversationId(senderId);
    },

    listConversationIds(senderId: string): string[] {
      const normalized = senderId.trim();
      const current = this.resolveConversationId(normalized);
      const known = conversationIdsBySender.get(normalized) || [];
      return known.includes(current) ? [...known] : [...known, current];
    },
  };
}
