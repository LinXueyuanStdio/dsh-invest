import { createContext, useContext } from 'react';
export interface ChatDockActions {
  onFocusApproval?(): void;
}

const ChatDockActionsContext = createContext<ChatDockActions>({});

export const ChatDockActionsProvider = ChatDockActionsContext.Provider;

export function useChatDockActions(): ChatDockActions {
  return useContext(ChatDockActionsContext);
}
