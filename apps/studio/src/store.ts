/**
 * The studio's state, in one Zustand store. Zustand is a small state library: a store is an object
 * plus functions that replace parts of it, and React components re-render when the part they read
 * changes.
 *
 * Golden rule: the diagram (`doc`) only ever changes through `apply(ops)`, which calls
 * core.applyOps. Opening a file replaces it wholesale; that is loading, not editing.
 *
 * Undo and redo use the inverse operations applyOps returns: each successful batch pushes its
 * inverse onto the undo stack, so one user action (a drag, a field edit) is one undo step.
 */
import {
  applyOps,
  readDiagram,
  validateDiagram,
  writeDiagram,
  type ApplyOpsResult,
  type DiagramDocument,
  type Issue,
  type Operation,
} from '@diagram/core';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { WorkspaceBackend } from './workspace/backend.js';

export interface LoadFailure {
  path: string;
  text: string;
  issues: Issue[];
}

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed';

export interface StudioState {
  backend: WorkspaceBackend | null;
  files: string[];
  /** The open file, relative to the workspace. */
  path: string | null;
  doc: DiagramDocument | null;
  leadingComment: string | undefined;
  /** Canonical text of the last saved (or loaded) version; `dirty` compares against it. */
  savedText: string;
  dirty: boolean;
  saveState: SaveState;
  /** Save automatically 1 s after the last change (only where saving writes in place). */
  autosave: boolean;
  /** Validation issues of the current document. */
  issues: Issue[];
  /** Set when the open file can't be read as a diagram (YAML or schema errors). */
  loadFailure: LoadFailure | null;
  /** A short message for the status bar (last error, "Saved"...). */
  message: string | null;
  /** Ids of selected elements and relations. */
  selection: string[];
  /** Problems in source text that could not be applied; null when the text is in sync. */
  sourceIssues: Issue[] | null;
  /** Inverse batches; the last one undoes the most recent change. */
  undoStack: Operation[][];
  redoStack: Operation[][];

  openWorkspace(backend: WorkspaceBackend): Promise<void>;
  openFile(path: string): Promise<void>;
  /** The only way to change the diagram. Returns core's result; rejected batches change nothing. */
  apply(ops: Operation[]): ApplyOpsResult | null;
  undo(): void;
  redo(): void;
  /**
   * Text typed in the source editor. Valid text replaces the document (through a replaceDocument
   * operation, so it can be undone); invalid text leaves the canvas as it was and is reported.
   */
  applyText(text: string): { applied: boolean; issues: Issue[] };
  select(ids: string[]): void;
  save(): Promise<void>;
  setAutosave(on: boolean): void;
  /** The current document as file text. */
  text(): string;
}

const empty = {
  backend: null,
  files: [],
  path: null,
  doc: null,
  leadingComment: undefined,
  savedText: '',
  dirty: false,
  saveState: 'saved',
  issues: [],
  loadFailure: null,
  message: null,
  selection: [],
  sourceIssues: null,
  undoStack: [],
  redoStack: [],
} satisfies Partial<StudioState>;

/** How many undo steps are kept. */
const HISTORY_LIMIT = 200;

export interface StudioStoreOptions {
  /** Milliseconds between the last change and an automatic save. */
  autosaveDelay?: number;
}

export function createStudioStore({ autosaveDelay = 1000 }: StudioStoreOptions = {}) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return createStore<StudioState>()((set, get) => {
    const scheduleAutosave = () => {
      clearTimeout(timer);
      const { autosave, backend, dirty } = get();
      if (!autosave || !dirty || !backend?.canWriteInPlace) return;
      timer = setTimeout(() => void get().save(), autosaveDelay);
    };

    /** Installs a new document after a successful batch and records its undo/redo. */
    const commit = (
      result: ApplyOpsResult,
      history: { undoStack: Operation[][]; redoStack: Operation[][] },
    ) => {
      const { leadingComment, savedText } = get();
      const text = writeDiagram(result.doc, { leadingComment });
      const ids = new Set([
        ...result.doc.elements.map((e) => e.id),
        ...result.doc.relations.map((r) => r.id),
      ]);
      const dirty = text !== savedText;
      set({
        doc: result.doc,
        issues: validateDiagram(result.doc),
        dirty,
        saveState: dirty ? 'unsaved' : 'saved',
        selection: get().selection.filter((id) => ids.has(id)),
        message: null,
        sourceIssues: null,
        ...history,
      });
      scheduleAutosave();
    };

    return {
      ...empty,
      autosave: true,

      async openWorkspace(backend) {
        clearTimeout(timer);
        const files = await backend.list();
        set({
          ...empty,
          backend,
          files,
          message: `Opened ${backend.name}: ${files.length} diagrams`,
        });
        if (files[0]) await get().openFile(files[0]);
      },

      async openFile(path) {
        const backend = get().backend;
        if (!backend) return;
        clearTimeout(timer);
        const text = await backend.read(path);
        const result = readDiagram(text);
        const fresh = {
          selection: [],
          undoStack: [],
          redoStack: [],
          dirty: false,
          sourceIssues: null,
        };
        if (!result.ok || !result.doc) {
          set({
            ...fresh,
            path,
            doc: null,
            issues: result.issues,
            loadFailure: { path, text, issues: result.issues },
            saveState: 'saved',
            message: `${path} has errors; fix them in the source panel.`,
          });
          return;
        }
        const canonical = writeDiagram(result.doc, { leadingComment: result.leadingComment });
        set({
          ...fresh,
          path,
          doc: result.doc,
          leadingComment: result.leadingComment,
          savedText: canonical,
          saveState: 'saved',
          issues: result.issues,
          loadFailure: null,
          message: null,
        });
      },

      apply(ops) {
        const { doc, undoStack } = get();
        if (!doc || ops.length === 0) return null;
        const result = applyOps(doc, ops);
        if (!result.ok) {
          set({ message: result.issues[0]?.message ?? 'That change was rejected.' });
          return result;
        }
        commit(result, {
          undoStack: [...undoStack, result.inverseOps].slice(-HISTORY_LIMIT),
          redoStack: [],
        });
        return result;
      },

      undo() {
        const { doc, undoStack, redoStack } = get();
        const batch = undoStack.at(-1);
        if (!doc || !batch) return;
        // Undo returns to a state that existed before, errors included.
        const result = applyOps(doc, batch, { allowNewErrors: true });
        if (!result.ok) {
          set({ message: `Can't undo: ${result.issues[0]?.message ?? 'unknown problem'}` });
          return;
        }
        commit(result, {
          undoStack: undoStack.slice(0, -1),
          redoStack: [...redoStack, result.inverseOps],
        });
      },

      redo() {
        const { doc, undoStack, redoStack } = get();
        const batch = redoStack.at(-1);
        if (!doc || !batch) return;
        const result = applyOps(doc, batch, { allowNewErrors: true });
        if (!result.ok) {
          set({ message: `Can't redo: ${result.issues[0]?.message ?? 'unknown problem'}` });
          return;
        }
        commit(result, {
          undoStack: [...undoStack, result.inverseOps],
          redoStack: redoStack.slice(0, -1),
        });
      },

      applyText(text) {
        const result = readDiagram(text);
        const errors = result.issues.filter((i) => i.severity === 'error');
        if (!result.ok || !result.doc || errors.length > 0) {
          set({ sourceIssues: result.issues });
          return { applied: false, issues: result.issues };
        }
        const { doc, path } = get();
        if (!doc) {
          // The file failed to load and has now been fixed in the source: open the fixed version.
          set({
            doc: result.doc,
            leadingComment: result.leadingComment,
            issues: result.issues,
            loadFailure: null,
            sourceIssues: null,
            dirty: true,
            saveState: 'unsaved',
            message: `${path} is valid now.`,
          });
          scheduleAutosave();
          return { applied: true, issues: result.issues };
        }
        const unchanged =
          writeDiagram(result.doc) === writeDiagram(doc) &&
          result.leadingComment === get().leadingComment;
        if (unchanged) {
          set({ sourceIssues: null });
          return { applied: true, issues: result.issues };
        }
        // The comment above the document is not part of it; take it from the text directly.
        set({ leadingComment: result.leadingComment });
        const applied = get().apply([{ op: 'replaceDocument', document: result.doc }]);
        if (!applied?.ok) {
          set({ sourceIssues: applied?.issues ?? result.issues });
          return { applied: false, issues: applied?.issues ?? result.issues };
        }
        return { applied: true, issues: result.issues };
      },

      select(ids) {
        set({ selection: ids });
      },

      async save() {
        const { backend, path, doc, saveState } = get();
        if (!backend || !path || !doc || saveState === 'saving') return;
        clearTimeout(timer);
        const text = get().text();
        set({ saveState: 'saving' });
        try {
          await backend.write(path, text);
        } catch (error) {
          // Keep the work: the document stays in memory and still counts as unsaved.
          set({
            saveState: 'failed',
            message: `Could not save ${path}: ${error instanceof Error ? error.message : String(error)}`,
          });
          return;
        }
        // Edits made while saving are still unsaved; autosave picks them up.
        const dirty = get().text() !== text;
        set({
          savedText: text,
          dirty,
          saveState: dirty ? 'unsaved' : 'saved',
          message: backend.canWriteInPlace ? `Saved ${path}` : `Downloaded ${path}`,
        });
        scheduleAutosave();
      },

      setAutosave(on) {
        set({ autosave: on });
        if (on) scheduleAutosave();
        else clearTimeout(timer);
      },

      text() {
        const { doc, leadingComment } = get();
        return doc ? writeDiagram(doc, { leadingComment }) : (get().loadFailure?.text ?? '');
      },
    };
  });
}

export type StudioStore = ReturnType<typeof createStudioStore>;

/** The app's single store. Tests create their own with createStudioStore(). */
export const studioStore = createStudioStore();

/** React hook: read part of the store, re-rendering when it changes. */
export function useStudio<T>(selector: (state: StudioState) => T): T {
  return useStore(studioStore, selector);
}
