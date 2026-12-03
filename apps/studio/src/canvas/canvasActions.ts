import { createContext, useContext } from 'react';

/** Actions node components can call; provided by the canvas. */
export interface CanvasActions {
  /** Finish inline editing of an element's name; `null` cancels. */
  finishRename(id: string, name: string | null): void;
  /** Collapse or expand a container. */
  toggleCollapse(id: string): void;
}

export const CanvasActionsContext = createContext<CanvasActions>({
  finishRename: () => undefined,
  toggleCollapse: () => undefined,
});

export function useCanvasActions(): CanvasActions {
  return useContext(CanvasActionsContext);
}
