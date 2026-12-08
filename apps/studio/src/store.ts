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
import { changedIds } from './editing/diff.js';
import {
  downloadText,
  memoryBackend,
  type WorkspaceBackend,
  type WorkspaceEvent,
} from './workspace/backend.js';

const DIAGRAM_SUFFIX = /(\.diagram)?\.ya?ml$/i;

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
  /** The storyboard step being viewed (0-based), or null to show the whole diagram. */
  step: number | null;
  /** "Trace path": the shortest chain of relations between two elements, lit up on the canvas. */
  trace: { from: string; to: string } | null;
  /** Presentation mode: full screen, editing UI hidden, steps played with camera moves. */
  presenting: boolean;
  /** Problems in source text that could not be applied; null when the text is in sync. */
  sourceIssues: Issue[] | null;
  /** The open file changed on disk while you had unsaved edits: which version to keep? */
  conflict: { path: string; text: string } | null;
  /** Ids just changed on disk by someone else (an agent); highlighted for a moment. */
  externalEdits: string[];
  /** Inverse batches; the last one undoes the most recent change. */
  undoStack: Operation[][];
  redoStack: Operation[][];

  openWorkspace(backend: WorkspaceBackend): Promise<void>;
  openFile(path: string): Promise<void>;
  /**
   * Opens diagram text that came from outside the workspace (a dropped .diagram.svg/.png or
   * .diagram.yaml) as a new, unsaved file called `name`; Save writes it. Without a workspace, one
   * is made for it.
   */
  restoreFile(name: string, text: string): Promise<void>;
  /**
   * Starts a new diagram (blank, or copied from a template) as an unsaved file called `name`, or
   * `name-2…` when that is taken; Save writes it. Without a workspace, a "New project" is made.
   */
  createFile(name: string, doc: DiagramDocument): Promise<void>;
  /** The only way to change the diagram. Returns core's result; rejected batches change nothing. */
  apply(ops: Operation[]): ApplyOpsResult | null;
  undo(): void;
  redo(): void;
  /**
   * Text typed in the source editor. Valid text replaces the document (through a replaceDocument
   * operation, so it can be undone); invalid text leaves the canvas as it was and is reported.
   */
  applyText(text: string): { applied: boolean; issues: Issue[] };
  /**
   * Shows the document other people in a collaborative room have made (see collab/session.ts):
   * like a change made on disk it goes through replaceDocument, but it is not an undo step of
   * yours, and your own undo history is kept (each undo batch is a few small operations).
   */
  applyRemote(doc: DiagramDocument, leadingComment: string | undefined): void;
  /** Answer a conflict: load the version on disk, or keep yours (saving will overwrite it). */
  resolveConflict(choice: 'theirs' | 'mine'): void;
  select(ids: string[]): void;
  /** View one step of the storyboard, or the whole diagram (null). */
  setStep(step: number | null): void;
  /** Light up the path between two elements, or stop (null). */
  setTrace(trace: { from: string; to: string } | null): void;
  /** Start presenting (from the step being viewed, else the first) or stop. */
  setPresenting(on: boolean): void;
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
  step: null,
  trace: null,
  presenting: false,
  sourceIssues: null,
  conflict: null,
  externalEdits: [],
  undoStack: [],
  redoStack: [],
} satisfies Partial<StudioState>;

/** How many undo steps are kept. */
const HISTORY_LIMIT = 200;

export interface StudioStoreOptions {
  /** Milliseconds between the last change and an automatic save. */
  autosaveDelay?: number;
  /** How long items changed on disk stay highlighted. */
  highlightMs?: number;
}

export function createStudioStore({
  autosaveDelay = 1000,
  highlightMs = 2000,
}: StudioStoreOptions = {}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let highlightTimer: ReturnType<typeof setTimeout> | undefined;
  let stopWatching: (() => void) | undefined;

  return createStore<StudioState>()((set, get) => {
    const scheduleAutosave = () => {
      clearTimeout(timer);
      const { autosave, backend, dirty, conflict } = get();
      // Never autosave over a version on disk you haven't chosen to replace.
      if (!autosave || !dirty || conflict || !backend?.canWriteInPlace) return;
      timer = setTimeout(() => void get().save(), autosaveDelay);
    };

    /** Shows the version on disk: one undoable step, saved state, changed items highlighted. */
    const loadExternal = (path: string, text: string) => {
      const result = readDiagram(text);
      const { doc, undoStack } = get();
      if (!result.ok || !result.doc || !doc) {
        set({
          message: `${path} changed on disk but can't be read; showing the last valid version.`,
        });
        return;
      }
      const applied = applyOps(doc, [{ op: 'replaceDocument', document: result.doc }], {
        allowNewErrors: true,
      });
      if (!applied.ok) return;
      const canonical = writeDiagram(result.doc, { leadingComment: result.leadingComment });
      const edited = changedIds(doc, result.doc);
      set({
        doc: applied.doc,
        leadingComment: result.leadingComment,
        issues: validateDiagram(applied.doc),
        savedText: canonical,
        dirty: false,
        saveState: 'saved',
        conflict: null,
        sourceIssues: null,
        undoStack: [...undoStack, applied.inverseOps].slice(-HISTORY_LIMIT),
        redoStack: [],
        externalEdits: edited,
        message: `${path} was changed on disk${edited.length ? `: ${edited.length} items updated` : ''}.`,
      });
      clearTimeout(highlightTimer);
      highlightTimer = setTimeout(() => set({ externalEdits: [] }), highlightMs);
    };

    const onWorkspaceEvent = async (event: WorkspaceEvent) => {
      const state = get();
      if (event.type !== 'changed') {
        const files = await state.backend?.list();
        if (files) set({ files });
        return;
      }
      if (event.path !== state.path) return;
      const result = readDiagram(event.text);
      const theirs = result.doc
        ? writeDiagram(result.doc, { leadingComment: result.leadingComment })
        : event.text;
      // Our own save coming back, or the same content: nothing to do.
      if (theirs === state.savedText || theirs === state.text()) return;
      if (!state.doc && result.ok) {
        await state.openFile(event.path);
        return;
      }
      if (state.dirty) {
        clearTimeout(timer);
        set({ conflict: { path: event.path, text: event.text } });
        return;
      }
      loadExternal(event.path, event.text);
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

    /** The open workspace, or a new in-memory one (Save downloads) called `name`. */
    async function ensureWorkspace(name: string): Promise<WorkspaceBackend> {
      const open = get().backend;
      if (open) return open;
      const backend = memoryBackend(name, {}, { canWriteInPlace: false, onWrite: downloadText });
      await get().openWorkspace(backend);
      return backend;
    }

    /** Shows `doc` as a new, unsaved file of the workspace; returns the free name it got. */
    function addUnsaved(
      name: string,
      doc: DiagramDocument,
      leadingComment: string | undefined,
      issues: Issue[],
    ): string {
      const files = get().files;
      const base = name.replace(DIAGRAM_SUFFIX, '');
      let path = name;
      for (let n = 2; files.includes(path); n++) path = `${base}-${n}.diagram.yaml`;
      clearTimeout(timer);
      set({
        path,
        files: [...files, path].sort(),
        doc,
        leadingComment,
        // Nothing saved yet: the whole file counts as an unsaved change.
        savedText: '',
        dirty: true,
        saveState: 'unsaved',
        issues,
        loadFailure: null,
        selection: [],
        step: null,
        trace: null,
        presenting: false,
        undoStack: [],
        redoStack: [],
        sourceIssues: null,
        conflict: null,
        externalEdits: [],
      });
      return path;
    }

    return {
      ...empty,
      autosave: true,

      async openWorkspace(backend) {
        clearTimeout(timer);
        stopWatching?.();
        stopWatching = backend.watch?.((event) => void onWorkspaceEvent(event));
        const files = await backend.list();
        set({
          ...empty,
          backend,
          files,
          message: `Opened ${backend.name}: ${files.length} diagrams`,
        });
        if (files[0]) await get().openFile(files[0]);
      },

      async restoreFile(name, text) {
        const result = readDiagram(text);
        if (!result.ok || !result.doc) {
          const first = result.issues.find((issue) => issue.severity === 'error');
          set({ message: `${name} is not a valid diagram: ${first?.message ?? 'unreadable'}` });
          return;
        }
        const backend = await ensureWorkspace('Restored files');
        // The same file already open in the workspace: just show it.
        if (get().files.includes(name) && (await backend.read(name).catch(() => null)) === text) {
          await get().openFile(name);
          set({ message: `${name} is already here, unchanged: opened it.` });
          return;
        }
        const path = addUnsaved(name, result.doc, result.leadingComment, result.issues);
        set({ message: `Restored ${path}. Save to keep it.` });
      },

      async createFile(name, doc) {
        const backend = await ensureWorkspace('New project');
        const path = addUnsaved(name, doc, undefined, validateDiagram(doc));
        // A folder or server workspace with autosave on: write the new file straight away.
        if (get().autosave && backend.canWriteInPlace) {
          await get().save();
          if (get().saveState === 'saved') set({ message: `Created ${path}.` });
          return;
        }
        set({ message: `Created ${path}. Save to keep it.` });
      },

      async openFile(path) {
        const backend = get().backend;
        if (!backend) return;
        clearTimeout(timer);
        const text = await backend.read(path);
        const result = readDiagram(text);
        const fresh = {
          selection: [],
          step: null,
          trace: null,
          presenting: false,
          undoStack: [],
          redoStack: [],
          dirty: false,
          sourceIssues: null,
          conflict: null,
          externalEdits: [],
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

      applyRemote(next, leadingComment) {
        const { doc, selection } = get();
        if (!doc) return;
        const applied = applyOps(doc, [{ op: 'replaceDocument', document: next }], {
          allowNewErrors: true,
        });
        if (!applied.ok) return;
        const ids = new Set([
          ...applied.doc.elements.map((e) => e.id),
          ...applied.doc.relations.map((r) => r.id),
        ]);
        const text = writeDiagram(applied.doc, { leadingComment });
        const dirty = text !== get().savedText;
        set({
          doc: applied.doc,
          leadingComment,
          issues: validateDiagram(applied.doc),
          dirty,
          saveState: dirty ? 'unsaved' : 'saved',
          selection: selection.filter((id) => ids.has(id)),
          sourceIssues: null,
        });
        scheduleAutosave();
      },

      resolveConflict(choice) {
        const { conflict } = get();
        if (!conflict) return;
        if (choice === 'theirs') {
          loadExternal(conflict.path, conflict.text);
          return;
        }
        // Keep yours: the disk version becomes the "saved" baseline, so yours counts as unsaved
        // and the next save (or autosave) replaces it.
        const result = readDiagram(conflict.text);
        set({
          conflict: null,
          savedText: result.doc
            ? writeDiagram(result.doc, { leadingComment: result.leadingComment })
            : conflict.text,
          dirty: true,
          saveState: 'unsaved',
        });
        scheduleAutosave();
      },

      select(ids) {
        set({ selection: ids });
      },

      setTrace(trace) {
        set({ trace });
      },

      setPresenting(on) {
        if (on === get().presenting || (on && !get().doc)) return;
        if (on) {
          const hasSteps = (get().doc?.steps?.length ?? 0) > 0;
          // Selection outlines and traces are editing aids; a presentation shows the story.
          set({
            presenting: true,
            selection: [],
            trace: null,
            step: hasSteps ? (get().step ?? 0) : null,
          });
        } else {
          set({ presenting: false, step: null });
        }
      },

      setStep(step) {
        const count = get().doc?.steps?.length ?? 0;
        set({ step: step === null || count === 0 ? null : Math.max(0, Math.min(count - 1, step)) });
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

/** The step being viewed, or null when there is none (or it no longer exists). */
export function currentStep(state: Pick<StudioState, 'step' | 'doc'>): number | null {
  const count = state.doc?.steps?.length ?? 0;
  return state.step !== null && state.step < count ? state.step : null;
}

/** React hook: read part of the store, re-rendering when it changes. */
export function useStudio<T>(selector: (state: StudioState) => T): T {
  return useStore(studioStore, selector);
}
