import { createContext, useContext, type ReactElement, type ReactNode } from 'react';

export interface ChatAgentActions {
  onOpenAgentSession?(sessionId: string): void;
}

const ChatAgentActionsContext = createContext<ChatAgentActions>({});

export function ChatAgentActionsProvider({ value, children }: { readonly value: ChatAgentActions; readonly children: ReactNode }): ReactElement {
  return <ChatAgentActionsContext.Provider value={value}>{children}</ChatAgentActionsContext.Provider>;
}

export function useChatAgentActions(): ChatAgentActions {
  return useContext(ChatAgentActionsContext);
}
