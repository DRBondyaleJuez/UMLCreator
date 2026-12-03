/**
 * The file's YAML in a CodeMirror 6 editor, kept in sync with the canvas:
 * - typing is applied 300 ms after the last key; invalid text is underlined and the canvas keeps
 *   the last valid version;
 * - edits on the canvas replace the text (unless you are typing in it);
 * - selecting an element highlights its YAML block, and moving the cursor into a block selects
 *   that element.
 */
import { readDiagram } from '@diagram/core';
import { autocompletion, type CompletionContext as CmContext } from '@codemirror/autocomplete';
import { yaml } from '@codemirror/lang-yaml';
import { linter, type Diagnostic } from '@codemirror/lint';
import { EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { studioStore } from '../store.js';
import { blockAtLine, completionsAt, findItemBlocks } from './yamlText.js';

const APPLY_DELAY = 300;

/** Lines of the selected element's block, highlighted. */
const setHighlight = StateEffect.define<{ from: number; to: number } | null>();
const highlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setHighlight)) continue;
      if (!effect.value) {
        next = Decoration.none;
        continue;
      }
      const doc = transaction.state.doc;
      const lines = [];
      const last = Math.min(effect.value.to, doc.lines);
      for (let n = effect.value.from; n <= last; n++) {
        lines.push(Decoration.line({ class: 'cm-selected-block' }).range(doc.line(n).from));
      }
      next = Decoration.set(lines);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Problems with the text, from core.readDiagram, underlined on their lines. */
const diagramLinter = linter(
  (view) => {
    const text = view.state.doc.toString();
    const { issues } = readDiagram(text);
    return issues.map((issue): Diagnostic => {
      const line = view.state.doc.line(
        Math.min(Math.max(issue.line ?? 1, 1), view.state.doc.lines),
      );
      return {
        from: line.from + (line.text.length - line.text.trimStart().length),
        to: line.to,
        severity: issue.severity,
        message: `${issue.path}: ${issue.message}${issue.fix ? `\nFix: ${issue.fix}` : ''}`,
      };
    });
  },
  { delay: APPLY_DELAY },
);

/** Schema-aware completion: keys for the current section, kinds, ids and setting values. */
function complete(context: CmContext) {
  const result = completionsAt(
    context.state.doc.toString(),
    context.pos,
    studioStore.getState().doc,
  );
  if (!result) return null;
  if (result.from === context.pos && !context.explicit && result.options.length > 20) return null;
  return { from: result.from, options: result.options, validFor: /^[\w.$-]*$/ };
}

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--ds-font-size-sm)',
    backgroundColor: 'var(--ds-color-background)',
  },
  '.cm-content': {
    fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace",
    caretColor: 'var(--ds-color-text)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--ds-color-surface)',
    color: 'var(--ds-color-text-muted)',
    border: 'none',
  },
  '.cm-selected-block': { backgroundColor: 'var(--ds-cat-1-fill)' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
});

export function SourceEditor() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** The store's text the editor last showed or produced; anything else is an outside change. */
    let synced = studioStore.getState().text();
    let fromEditor = false;
    /** True while the editor's text is being replaced from outside, so it isn't applied back. */
    let replacing = false;

    const applyNow = (text: string) => {
      fromEditor = true;
      studioStore.getState().applyText(text);
      fromEditor = false;
      synced = studioStore.getState().text();
    };

    const extensions: Extension[] = [
      basicSetup,
      yaml(),
      theme,
      highlightField,
      diagramLinter,
      autocompletion({ override: [complete] }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !replacing) {
          clearTimeout(timer);
          const text = update.state.doc.toString();
          timer = setTimeout(() => applyNow(text), APPLY_DELAY);
        }
        // Moving the cursor into an element's block selects it on the canvas.
        if (update.selectionSet && update.view.hasFocus) {
          const line = update.state.doc.lineAt(update.state.selection.main.head).number;
          const block = blockAtLine(findItemBlocks(update.state.doc.toString()), line);
          const current = studioStore.getState().selection;
          if (block && !(current.length === 1 && current[0] === block.id)) {
            studioStore.getState().select([block.id]);
          }
        }
      }),
    ];

    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: synced, extensions }),
    });

    const highlightSelection = () => {
      const [id, ...rest] = studioStore.getState().selection;
      const block =
        id && rest.length === 0
          ? findItemBlocks(view.state.doc.toString()).find((b) => b.id === id)
          : undefined;
      view.dispatch({
        effects: [
          setHighlight.of(block ? { from: block.fromLine, to: block.toLine } : null),
          ...(block && !view.hasFocus
            ? [EditorView.scrollIntoView(view.state.doc.line(block.fromLine).from, { y: 'center' })]
            : []),
        ],
      });
    };

    const unsubscribe = studioStore.subscribe((state, previous) => {
      const text = state.text();
      // A change made elsewhere (canvas, inspector, undo, another file): show it, unless the
      // change came from this editor or you are in the middle of typing.
      const external =
        state.externalEdits !== previous.externalEdits && state.externalEdits.length > 0;
      if (
        !fromEditor &&
        text !== synced &&
        (state.path !== previous.path || !view.hasFocus || external)
      ) {
        clearTimeout(timer);
        synced = text;
        replacing = true;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
        replacing = false;
      }
      if (state.selection !== previous.selection || state.doc !== previous.doc)
        highlightSelection();
    });
    highlightSelection();

    return () => {
      clearTimeout(timer);
      unsubscribe();
      view.destroy();
    };
  }, []);

  return <div className="source-editor" ref={host} />;
}
