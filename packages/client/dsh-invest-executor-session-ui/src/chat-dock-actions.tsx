import { createContext, useContext } from 'react';
import type { DockTab } from './state.ts';

export interface ChatDockActions {
  onOpenDock?(tab: DockTab): void;
  onFocusApproval?(): void;
}

const ChatDockActionsContext = createContext<ChatDockActions>({});

export const ChatDockActionsProvider = ChatDockActionsContext.Provider;

export function useChatDockActions(): ChatDockActions {
  return useContext(ChatDockActionsContext);
}
