import {
  DIAGRAM_TYPES,
  type DiagramDocument,
  type DiagramElement,
  type DiagramRelation,
  type Operation,
} from '@diagram/core';
import { issuesByItem } from '../editing/create.js';
import {
  displayValue,
  elementFields,
  fieldOperation,
  objectValue,
  parseValue,
  relationFields,
  type FieldSpec,
} from '../editing/schemaForm.js';
import { HidePanelButton } from '../layout/PanelControls.js';
import { studioStore, useStudio } from '../store.js';

type Target =
  | { group: 'element'; item: DiagramElement }
  | { group: 'relation'; item: DiagramRelation };

function apply(op: Operation | null) {
  if (op) studioStore.getState().apply([op]);
}

/**
 * One form field. Text commits when you press Enter or leave the field (not on every key), so a
 * half-typed value never reaches the file. `key` resets it when the document changes underneath.
 */
function Field({
  field,
  value,
  onCommit,
  ids,
  containers = [],
}: {
  field: FieldSpec;
  value: unknown;
  onCommit: (value: unknown) => void;
  ids: string[];
  /** Containers this item could sit in, for the `parent` field. */
  containers?: string[];
}) {
  const text = displayValue(field, value);
  const commit = (raw: string) => onCommit(parseValue(field, raw));
  const label = `${field.label}${field.optional ? '' : ' *'}`;

  if (field.kind === 'enum' || field.kind === 'ref' || field.kind === 'parent') {
    const options =
      field.kind === 'enum' ? (field.options ?? []) : field.kind === 'parent' ? containers : ids;
    return (
      <label className="field">
        <span>{label}</span>
        <select value={text} onChange={(e) => commit(e.target.value)}>
          {field.optional && <option value="">(none)</option>}
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
    );
  }
  if (field.kind === 'boolean') {
    // Unticking removes the field (false is the default), keeping the file short.
    return (
      <label className="field field-check">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onCommit(e.target.checked ? true : null)}
        />
        <span>{field.label}</span>
      </label>
    );
  }
  if (field.kind === 'lines' || field.kind === 'longText') {
    return (
      <label className="field">
        <span>
          {label}
          {field.kind === 'lines' && ' (one per line)'}
        </span>
        <textarea
          key={text}
          defaultValue={text}
          rows={field.kind === 'lines' ? Math.max(3, text.split('\n').length + 1) : 3}
          onBlur={(e) => commit(e.target.value)}
          spellCheck={field.kind !== 'lines'}
        />
      </label>
    );
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        key={text}
        defaultValue={text}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value);
          if (e.key === 'Escape') e.currentTarget.value = text;
        }}
      />
    </label>
  );
}

function ItemForm({ doc, target }: { doc: DiagramDocument; target: Target }) {
  const fields = target.group === 'element' ? elementFields(doc.type) : relationFields(doc.type);
  const ids = doc.elements.map((e) => e.id);
  const containerKinds = DIAGRAM_TYPES[doc.type].containerKinds;
  const containers = doc.elements
    .filter((e) => containerKinds.includes(e.kind) && e.id !== target.item.id)
    .map((e) => e.id);
  const record = target.item as Record<string, unknown>;
  const issues = useStudio((s) => s.issues);

  return (
    <>
      <h2>
        {target.group === 'element' ? 'Element' : 'Relation'} · {target.item.id}
      </h2>
      {fields.map((field) => {
        if (field.kind === 'id' && target.group === 'relation') {
          return (
            <div className="field" key={field.key}>
              <span>Id</span>
              <code>{target.item.id}</code>
            </div>
          );
        }
        if (field.kind === 'object') {
          const current = record[field.key] as Record<string, unknown> | undefined;
          return (
            <fieldset className="field" key={field.key}>
              <legend>{field.label}</legend>
              {(field.fields ?? []).map((sub) => (
                <Field
                  key={sub.key}
                  field={sub}
                  ids={ids}
                  value={current?.[sub.key]}
                  onCommit={(value) =>
                    apply(fieldOperation(target, field, objectValue(current, sub.key, value)))
                  }
                />
              ))}
            </fieldset>
          );
        }
        return (
          <Field
            key={field.key}
            field={field}
            ids={ids}
            containers={containers}
            value={record[field.key]}
            onCommit={(value) => {
              apply(fieldOperation(target, field, value));
              if (field.kind === 'id' && typeof value === 'string') {
                const id = studioStore.getState().doc?.elements.some((e) => e.id === value);
                if (id) studioStore.getState().select([value]);
              }
            }}
          />
        );
      })}
      <ItemIssues id={target.item.id} doc={doc} issues={issues} />
    </>
  );
}

function ItemIssues({
  id,
  doc,
  issues,
}: {
  id: string;
  doc: DiagramDocument;
  issues: ReturnType<typeof studioStore.getState>['issues'];
}) {
  const mine = issuesByItem(doc, issues).get(id) ?? [];
  if (mine.length === 0) return null;
  return (
    <ul className="problems item-problems">
      {mine.map((issue, i) => (
        <li key={i}>
          <span className={`severity-${issue.severity}`}>{issue.severity}</span> {issue.message}
          {issue.fix && <div className="fix">Fix: {issue.fix}</div>}
        </li>
      ))}
    </ul>
  );
}

function DiagramForm({ doc }: { doc: DiagramDocument }) {
  const meta = (changes: Record<string, unknown>) =>
    studioStore.getState().apply([{ op: 'setMeta', changes }]);
  return (
    <>
      <h2>Diagram</h2>
      <label className="field">
        <span>Title *</span>
        <input
          key={doc.title}
          defaultValue={doc.title}
          onBlur={(e) =>
            e.target.value.trim() &&
            e.target.value !== doc.title &&
            meta({ title: e.target.value.trim() })
          }
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea
          key={doc.description ?? ''}
          rows={3}
          defaultValue={doc.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (doc.description ?? '') &&
            meta({ description: e.target.value.trim() || null })
          }
        />
      </label>
      <div className="field">
        <span>Type</span>
        {doc.type} · {doc.elements.length} elements · {doc.relations.length} relations
      </div>
      <p className="hint">
        Select an element or a relation to edit it. Drag from the palette to add elements; drag from
        one element&apos;s edge to another to relate them; double-click an element to rename it.
      </p>
    </>
  );
}

/** With exactly two elements selected: light up the shortest chain of relations between them. */
function TracePathButton({ doc, selection }: { doc: DiagramDocument; selection: string[] }) {
  const elements = selection.filter((id) => doc.elements.some((e) => e.id === id));
  if (selection.length !== 2 || elements.length !== 2) return null;
  const [from, to] = elements as [string, string];
  return (
    <div className="field">
      <button
        title="Highlight the shortest chain of relations between the two selected elements (T)"
        onClick={() => studioStore.getState().setTrace({ from, to })}
      >
        Trace path between them
      </button>
    </div>
  );
}

/** Edits the selected element or relation, or the diagram itself when nothing is selected. */
export function Inspector() {
  const doc = useStudio((s) => s.doc);
  const selection = useStudio((s) => s.selection);

  let content;
  if (!doc) content = <p className="empty">Nothing open.</p>;
  else if (selection.length === 1) {
    const id = selection[0];
    const element = doc.elements.find((e) => e.id === id);
    const relation = doc.relations.find((r) => r.id === id);
    const target: Target | null = element
      ? { group: 'element', item: element }
      : relation
        ? { group: 'relation', item: relation }
        : null;
    content = target ? <ItemForm doc={doc} target={target} /> : <DiagramForm doc={doc} />;
  } else if (selection.length > 1) {
    content = (
      <>
        <h2>{selection.length} selected</h2>
        <p className="hint">Select one item to edit its fields.</p>
        <TracePathButton doc={doc} selection={selection} />
      </>
    );
  } else content = <DiagramForm doc={doc} />;

  return (
    <aside className="panel inspector" aria-label="Inspector">
      <div className="panel-head">
        <h2>Inspector</h2>
        <HidePanelButton panel="inspector" />
      </div>
      {/* The inspector is a wide strip under the canvas, so its fields flow into columns. */}
      <div className="panel-body inspector-body">{content}</div>
    </aside>
  );
}
