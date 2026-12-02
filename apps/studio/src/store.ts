/**
 * The studio's state, in one Zustand store. Zustand is a small state library: a store is an object
 * plus functions that replace parts of it, and React components re-render when the part they read
 * changes.
 *
 * Golden rule: the diagram (`doc`) only ever changes through `apply(ops)`, which calls
 * core.applyOps. Opening a file replaces it wholesale; that is loading, not editing.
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
  /** Validation issues of the current document. */
  issues: Issue[];
  /** Set when the open file can't be read as a diagram (YAML or schema errors). */
  loadFailure: LoadFailure | null;
  /** A short message for the status bar (last error, "Saved"...). */
  message: string | null;
  /** Ids of selected elements and relations. */
  selection: string[];

  openWorkspace(backend: WorkspaceBackend): Promise<void>;
  openFile(path: string): Promise<void>;
  /** The only way to change the diagram. Returns core's result; rejected batches change nothing. */
  apply(ops: Operation[]): ApplyOpsResult | null;
  select(ids: string[]): void;
  save(): Promise<void>;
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
  issues: [],
  loadFailure: null,
  message: null,
  selection: [],
} satisfies Partial<StudioState>;

export function createStudioStore() {
  return createStore<StudioState>()((set, get) => ({
    ...empty,

    async openWorkspace(backend) {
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
      const text = await backend.read(path);
      const result = readDiagram(text);
      if (!result.ok || !result.doc) {
        set({
          path,
          doc: null,
          issues: result.issues,
          loadFailure: { path, text, issues: result.issues },
          selection: [],
          dirty: false,
          message: `${path} has errors; fix them in the source panel.`,
        });
        return;
      }
      const canonical = writeDiagram(result.doc, { leadingComment: result.leadingComment });
      set({
        path,
        doc: result.doc,
        leadingComment: result.leadingComment,
        savedText: canonical,
        dirty: false,
        issues: result.issues,
        loadFailure: null,
        selection: [],
        message: null,
      });
    },

    apply(ops) {
      const { doc, leadingComment, savedText } = get();
      if (!doc) return null;
      const result = applyOps(doc, ops);
      if (!result.ok) {
        set({ message: result.issues[0]?.message ?? 'That change was rejected.' });
        return result;
      }
      const text = writeDiagram(result.doc, { leadingComment });
      const ids = new Set([
        ...result.doc.elements.map((e) => e.id),
        ...result.doc.relations.map((r) => r.id),
      ]);
      set({
        doc: result.doc,
        issues: validateDiagram(result.doc),
        dirty: text !== savedText,
        selection: get().selection.filter((id) => ids.has(id)),
        message: null,
      });
      return result;
    },

    select(ids) {
      set({ selection: ids });
    },

    async save() {
      const { backend, path, doc } = get();
      if (!backend || !path || !doc) return;
      const text = get().text();
      await backend.write(path, text);
      set({
        savedText: text,
        dirty: false,
        message: backend.canWriteInPlace ? `Saved ${path}` : `Downloaded ${path}`,
      });
    },

    text() {
      const { doc, leadingComment } = get();
      return doc ? writeDiagram(doc, { leadingComment }) : (get().loadFailure?.text ?? '');
    },
  }));
}

export type StudioStore = ReturnType<typeof createStudioStore>;

/** The app's single store. Tests create their own with createStudioStore(). */
export const studioStore = createStudioStore();

/** React hook: read part of the store, re-rendering when it changes. */
export function useStudio<T>(selector: (state: StudioState) => T): T {
  return useStore(studioStore, selector);
}
