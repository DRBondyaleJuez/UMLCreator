import { createContext, useContext } from 'react';

/** Actions node components can call; provided by the canvas. */
export interface CanvasActions {
  /** Finish inline editing of an element's name; `null` cancels. */
  finishRename(id: string, name: string | null): void;
  /** Collapse or expand a container. */
  toggleCollapse(id: string): void;
  /** Sequence diagrams: start dragging a message up or down to change its order. */
  startReorder(id: string, event: React.PointerEvent): void;
}

export const CanvasActionsContext = createContext<CanvasActions>({
  finishRename: () => undefined,
  toggleCollapse: () => undefined,
  startReorder: () => undefined,
});

export function useCanvasActions(): CanvasActions {
  return useContext(CanvasActionsContext);
}
