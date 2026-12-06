/**
 * Edit operations: the only way a diagram changes.
 *
 * A drag in the studio, a `dstudio ops` command and an MCP `apply_ops` call all become the same
 * small JSON operations, applied by applyOps. That keeps humans and agents in sync and gives
 * undo for free: every operation reports its inverse.
 *
 * applyOps is pure (the input document is never modified) and atomic: if any operation fails,
 * or the result would contain errors that weren't there before, nothing is applied.
 */
import { z } from 'zod';
import { formatPath, hasErrors, type Issue } from './issues.js';
import { DiagramDocumentSchema, type DiagramDocument } from './schema.js';
import { closest } from './suggest.js';
import { validateDiagram } from './validate.js';
import { normalizeDiagram } from './yaml.js';

// ---------------------------------------------------------------------------------------------
// Operation types
// ---------------------------------------------------------------------------------------------

const Id = z.string().min(1);
const Index = z.number().int().nonnegative();
/** Field changes; `null` removes an optional field. */
const Changes = z.record(z.string(), z.unknown());
const Item = z.record(z.string(), z.unknown());

export const OperationSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('addElement'), element: Item, index: Index.optional() }).strict(),
  z.object({ op: z.literal('updateElement'), id: Id, changes: Changes }).strict(),
  z.object({ op: z.literal('removeElement'), id: Id }).strict(),
  z.object({ op: z.literal('renameElement'), id: Id, newId: Id }).strict(),
  z.object({ op: z.literal('addRelation'), relation: Item, index: Index.optional() }).strict(),
  z.object({ op: z.literal('updateRelation'), id: Id, changes: Changes }).strict(),
  z.object({ op: z.literal('removeRelation'), id: Id }).strict(),
  z
    .object({ op: z.literal('pin'), id: Id, x: z.number().finite(), y: z.number().finite() })
    .strict(),
  z.object({ op: z.literal('unpin'), id: Id }).strict(),
  z.object({ op: z.literal('setStyle'), changes: Changes }).strict(),
  z.object({ op: z.literal('setLayout'), changes: Changes }).strict(),
  z.object({ op: z.literal('setMeta'), changes: Changes }).strict(),
  z.object({ op: z.literal('addStep'), step: Item, index: Index.optional() }).strict(),
  z.object({ op: z.literal('updateStep'), index: Index, changes: Changes }).strict(),
  z.object({ op: z.literal('removeStep'), index: Index }).strict(),
  /** Moves the step at `index` so it becomes step `to` (reordering the storyboard). */
  z.object({ op: z.literal('moveStep'), index: Index, to: Index }).strict(),
  /** Moves an element or relation to a position in its list (participant or message order). */
  z.object({ op: z.literal('moveElement'), id: Id, index: Index }).strict(),
  z.object({ op: z.literal('moveRelation'), id: Id, index: Index }).strict(),
  /** Sequence diagrams: a fragment (alt, loop, opt, par...) around a range of messages. */
  z.object({ op: z.literal('addFragment'), fragment: Item, index: Index.optional() }).strict(),
  z.object({ op: z.literal('updateFragment'), id: Id, changes: Changes }).strict(),
  z.object({ op: z.literal('removeFragment'), id: Id }).strict(),
  /** The whole document at once, e.g. after editing the file's text. Its inverse restores the old one. */
  z.object({ op: z.literal('replaceDocument'), document: Item }).strict(),
]);

export type Operation = z.infer<typeof OperationSchema>;
export type OperationName = Operation['op'];

export const OPERATION_NAMES: readonly OperationName[] = OperationSchema.options.map(
  (o) => o.shape.op.value,
);

export interface ApplyOpsOptions {
  /** Accept a result with errors the original didn't have (for undo and redo). */
  allowNewErrors?: boolean;
}

export interface ApplyOpsResult {
  /** False when nothing was applied; `issues` says why. */
  ok: boolean;
  /** The new document, or the original one (same object) when `ok` is false. */
  doc: DiagramDocument;
  /** Operations that undo this batch, in the order to apply them. Empty when `ok` is false. */
  inverseOps: Operation[];
  /** Why the batch was rejected, or the remaining issues of the new document. */
  issues: Issue[];
}

// ---------------------------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------------------------

type Plain = Record<string, unknown>;
type Working = DiagramDocument & Plain;

class OpError extends Error {
  constructor(
    readonly issue: Omit<Issue, 'severity' | 'code' | 'path'>,
    readonly field?: string,
  ) {
    super(issue.message);
  }
}

const STEP_LISTS = ['show', 'hide', 'highlight', 'flow', 'pulse'] as const;
const STYLE_FIELDS = ['theme', 'legend'];
const LAYOUT_FIELDS = ['engine', 'direction'];
const META_FIELDS = ['title', 'description', '$schema'];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function notFound(what: string, id: string, ids: string[]): OpError {
  const match = closest(id, ids);
  return new OpError({
    message: `there is no ${what} with id '${id}'.${match ? ` Did you mean '${match}'?` : ''}`,
    fix: match ? `Use '${match}'.` : `Existing ${what} ids: ${ids.join(', ') || '(none)'}.`,
  });
}

/** Apply field changes (null/undefined removes) and return the changes that undo them. */
function applyChanges(target: Plain, changes: Plain): Plain {
  const undo: Plain = {};
  for (const [key, value] of Object.entries(changes)) {
    undo[key] = key in target ? clone(target[key]) : null;
    if (value === null || value === undefined) delete target[key];
    else target[key] = clone(value);
  }
  return undo;
}

function checkFields(changes: Plain, allowed: string[], hint: string): void {
  for (const key of Object.keys(changes)) {
    if (allowed.includes(key)) continue;
    const match = closest(key, allowed);
    throw new OpError(
      {
        message: `'${key}' can't be changed with this operation.${match ? ` Did you mean '${match}'?` : ''}`,
        fix: `Allowed fields: ${allowed.join(', ')}. ${hint}`.trim(),
      },
      'changes',
    );
  }
}

function insertAt<T>(list: T[], item: T, index: number | undefined): number {
  const at = index === undefined ? list.length : Math.min(index, list.length);
  list.splice(at, 0, item);
  return at;
}

/** Remove references to `ids` from every step; return updateStep ops that restore them. */
function removeStepRefs(doc: Working, ids: Set<string>): Operation[] {
  const restore: Operation[] = [];
  (doc.steps ?? []).forEach((step, index) => {
    const changes: Plain = {};
    for (const list of STEP_LISTS) {
      const refs = step[list];
      if (!refs?.some((ref) => ids.has(ref))) continue;
      changes[list] = [...refs];
      const kept = refs.filter((ref) => !ids.has(ref));
      if (kept.length > 0) step[list] = kept;
      else delete step[list];
    }
    // A path whose end is gone can't be traced: drop it (undo puts it back).
    const path = step.highlightPath;
    if (path && (ids.has(path.from) || ids.has(path.to))) {
      changes.highlightPath = { ...path };
      delete step.highlightPath;
    }
    if (Object.keys(changes).length > 0) restore.push({ op: 'updateStep', index, changes });
  });
  return restore;
}

function renameRefs(list: string[] | undefined, from: string, to: string): string[] | undefined {
  return list?.map((ref) => (ref === from ? to : ref));
}

function stepAt(doc: Working, index: number) {
  const step = doc.steps?.[index];
  if (!step) {
    throw new OpError(
      {
        message: `there is no step ${index} (the diagram has ${doc.steps?.length ?? 0} steps, numbered from 0).`,
        fix: 'Use an existing step index.',
      },
      'index',
    );
  }
  return step;
}

// ---------------------------------------------------------------------------------------------
// One operation
// ---------------------------------------------------------------------------------------------

/** Apply one operation to `doc` in place and return the operations that undo it. */
type FragmentPlain = Plain & { id: string; from: string; to: string; else?: { at: string }[] };

/** The document's fragments list; only sequence diagrams have one. */
function fragmentList(doc: Working): FragmentPlain[] {
  if (doc.type !== 'sequence') {
    throw new OpError({
      message: `fragments are only for sequence diagrams; this is a ${doc.type} diagram.`,
      fix: 'Use element and relation operations instead.',
    });
  }
  const target = doc as Plain;
  target.fragments ??= [];
  return target.fragments as FragmentPlain[];
}

function findFragment(doc: Working, id: string): { index: number; fragment: FragmentPlain } {
  const fragments = fragmentList(doc);
  const index = fragments.findIndex((f) => f.id === id);
  if (index < 0)
    throw notFound(
      'fragment',
      id,
      fragments.map((f) => f.id),
    );
  return { index, fragment: fragments[index]! };
}

/** Removes fragments that refer to removed messages; returns the operations that restore them. */
function removeFragmentRefs(doc: Working, removed: Set<string>): Operation[] {
  if (doc.type !== 'sequence') return [];
  const fragments = ((doc as Plain).fragments ?? []) as FragmentPlain[];
  const restore: Operation[] = [];
  for (let i = 0; i < fragments.length; ) {
    const f = fragments[i]!;
    const refs = [f.from, f.to, ...(f.else ?? []).map((s) => s.at)];
    if (refs.some((ref) => removed.has(ref))) {
      restore.push({ op: 'addFragment', fragment: clone(f), index: i + restore.length });
      fragments.splice(i, 1);
    } else i++;
  }
  return restore;
}

function applyOne(doc: Working, op: Operation): Operation[] {
  const elements = doc.elements as Plain[] as (Plain & { id: string })[];
  const relations = doc.relations as Plain[] as (Plain & {
    id: string;
    from: string;
    to: string;
  })[];
  const elementIds = () => elements.map((el) => el.id);
  const relationIds = () => relations.map((rel) => rel.id);
  const findElement = (id: string) => {
    const index = elements.findIndex((el) => el.id === id);
    if (index < 0) throw notFound('element', id, elementIds());
    return { index, element: elements[index]! };
  };
  const findRelation = (id: string) => {
    const index = relations.findIndex((rel) => rel.id === id);
    if (index < 0) throw notFound('relation', id, relationIds());
    return { index, relation: relations[index]! };
  };

  switch (op.op) {
    case 'addElement': {
      const element = clone(op.element);
      if (typeof element.id !== 'string') {
        throw new OpError(
          { message: 'the new element needs an id.', fix: 'Add "id" to element.' },
          'element',
        );
      }
      insertAt(elements, element as Plain & { id: string }, op.index);
      return [{ op: 'removeElement', id: element.id }];
    }

    case 'updateElement': {
      if ('id' in op.changes) {
        throw new OpError(
          {
            message: "an element's id can't be changed with updateElement.",
            fix: 'Use renameElement, which also updates references.',
          },
          'changes',
        );
      }
      const { element } = findElement(op.id);
      return [{ op: 'updateElement', id: op.id, changes: applyChanges(element, op.changes) }];
    }

    case 'removeElement': {
      const { index, element } = findElement(op.id);
      elements.splice(index, 1);
      const inverse: Operation[] = [{ op: 'addElement', element: clone(element), index }];
      // Relations that touch the element go too; re-added in ascending index order on undo.
      const removedIds = new Set([op.id]);
      const restoreRelations: Operation[] = [];
      for (let i = 0; i < relations.length; ) {
        const rel = relations[i]!;
        if (rel.from === op.id || rel.to === op.id) {
          restoreRelations.push({
            op: 'addRelation',
            relation: clone(rel),
            index: i + restoreRelations.length,
          });
          removedIds.add(rel.id);
          relations.splice(i, 1);
        } else i++;
      }
      inverse.push(
        ...restoreRelations,
        ...removeStepRefs(doc, removedIds),
        ...removeFragmentRefs(doc, removedIds),
      );
      // Elements inside a removed container stay, one level up.
      for (const child of elements) {
        if (child.parent !== op.id) continue;
        delete child.parent;
        inverse.push({ op: 'updateElement', id: child.id, changes: { parent: op.id } });
      }
      const pin = doc.layout?.pinned?.[op.id];
      if (pin) {
        delete doc.layout!.pinned![op.id];
        inverse.push({ op: 'pin', id: op.id, x: pin.x, y: pin.y });
      }
      return inverse;
    }

    case 'renameElement': {
      const { element } = findElement(op.id);
      if (op.newId === op.id) return [];
      if (elementIds().includes(op.newId) || relationIds().includes(op.newId)) {
        throw new OpError(
          { message: `id '${op.newId}' is already used.`, fix: 'Choose an unused id.' },
          'newId',
        );
      }
      element.id = op.newId;
      for (const child of elements) if (child.parent === op.id) child.parent = op.newId;
      for (const rel of relations) {
        if (rel.from === op.id) rel.from = op.newId;
        if (rel.to === op.id) rel.to = op.newId;
      }
      for (const step of doc.steps ?? []) {
        for (const list of STEP_LISTS) {
          const renamed = renameRefs(step[list], op.id, op.newId);
          if (renamed) step[list] = renamed;
        }
        const path = step.highlightPath;
        if (path?.from === op.id) path.from = op.newId;
        if (path?.to === op.id) path.to = op.newId;
      }
      const pinned = doc.layout?.pinned;
      if (pinned?.[op.id]) {
        pinned[op.newId] = pinned[op.id]!;
        delete pinned[op.id];
      }
      return [{ op: 'renameElement', id: op.newId, newId: op.id }];
    }

    case 'addRelation': {
      const relation = clone(op.relation);
      if (typeof relation.id !== 'string') {
        throw new OpError(
          { message: 'the new relation needs an id.', fix: 'Add "id" to relation.' },
          'relation',
        );
      }
      insertAt(relations, relation as Plain & { id: string; from: string; to: string }, op.index);
      return [{ op: 'removeRelation', id: relation.id }];
    }

    case 'updateRelation': {
      if ('id' in op.changes) {
        throw new OpError(
          {
            message: "a relation's id can't be changed.",
            fix: 'Remove the relation and add it again with the new id.',
          },
          'changes',
        );
      }
      const { relation } = findRelation(op.id);
      return [{ op: 'updateRelation', id: op.id, changes: applyChanges(relation, op.changes) }];
    }

    case 'removeRelation': {
      const { index, relation } = findRelation(op.id);
      relations.splice(index, 1);
      return [
        { op: 'addRelation', relation: clone(relation), index },
        ...removeStepRefs(doc, new Set([op.id])),
        ...removeFragmentRefs(doc, new Set([op.id])),
      ];
    }

    case 'moveElement': {
      const { index, element } = findElement(op.id);
      const target = Math.min(op.index, elements.length - 1);
      elements.splice(index, 1);
      elements.splice(target, 0, element);
      return [{ op: 'moveElement', id: op.id, index }];
    }

    case 'moveRelation': {
      const { index, relation } = findRelation(op.id);
      const target = Math.min(op.index, relations.length - 1);
      relations.splice(index, 1);
      relations.splice(target, 0, relation);
      return [{ op: 'moveRelation', id: op.id, index }];
    }

    case 'addFragment': {
      const fragments = fragmentList(doc);
      const fragment = clone(op.fragment);
      if (typeof fragment.id !== 'string') {
        throw new OpError(
          { message: 'the new fragment needs an id.', fix: 'Add "id" to fragment.' },
          'fragment',
        );
      }
      insertAt(fragments, fragment as Plain & { id: string }, op.index);
      return [{ op: 'removeFragment', id: fragment.id }];
    }

    case 'updateFragment': {
      const fragment = findFragment(doc, op.id).fragment;
      if ('id' in op.changes) {
        throw new OpError(
          {
            message: "a fragment's id can't be changed.",
            fix: 'Remove the fragment and add it again with the new id.',
          },
          'changes',
        );
      }
      return [{ op: 'updateFragment', id: op.id, changes: applyChanges(fragment, op.changes) }];
    }

    case 'removeFragment': {
      const { index, fragment } = findFragment(doc, op.id);
      fragmentList(doc).splice(index, 1);
      return [{ op: 'addFragment', fragment: clone(fragment), index }];
    }

    case 'pin': {
      findElement(op.id);
      doc.layout ??= {};
      doc.layout.pinned ??= {};
      const previous = doc.layout.pinned[op.id];
      doc.layout.pinned[op.id] = { x: op.x, y: op.y };
      return [
        previous
          ? { op: 'pin', id: op.id, x: previous.x, y: previous.y }
          : { op: 'unpin', id: op.id },
      ];
    }

    case 'unpin': {
      const previous = doc.layout?.pinned?.[op.id];
      if (!previous) return [];
      delete doc.layout!.pinned![op.id];
      return [{ op: 'pin', id: op.id, x: previous.x, y: previous.y }];
    }

    case 'setStyle': {
      checkFields(op.changes, STYLE_FIELDS, '');
      doc.style ??= {};
      return [{ op: 'setStyle', changes: applyChanges(doc.style as Plain, op.changes) }];
    }

    case 'setLayout': {
      checkFields(op.changes, LAYOUT_FIELDS, 'Use pin and unpin for positions.');
      doc.layout ??= {};
      return [{ op: 'setLayout', changes: applyChanges(doc.layout as Plain, op.changes) }];
    }

    case 'setMeta': {
      checkFields(op.changes, META_FIELDS, 'The diagram id, type and version are fixed.');
      return [{ op: 'setMeta', changes: applyChanges(doc, op.changes) }];
    }

    case 'addStep': {
      doc.steps ??= [];
      const index = insertAt(doc.steps as Plain[], clone(op.step), op.index);
      return [{ op: 'removeStep', index }];
    }

    case 'updateStep': {
      const step = stepAt(doc, op.index);
      return [
        { op: 'updateStep', index: op.index, changes: applyChanges(step as Plain, op.changes) },
      ];
    }

    case 'removeStep': {
      const step = stepAt(doc, op.index);
      doc.steps!.splice(op.index, 1);
      return [{ op: 'addStep', step: clone(step) as Plain, index: op.index }];
    }

    case 'moveStep': {
      const step = stepAt(doc, op.index);
      const steps = doc.steps!;
      const target = Math.min(op.to, steps.length - 1);
      steps.splice(op.index, 1);
      steps.splice(target, 0, step);
      return [{ op: 'moveStep', index: target, to: op.index }];
    }
    case 'replaceDocument': {
      const parsed = DiagramDocumentSchema.safeParse(op.document);
      if (!parsed.success) {
        const problem = validateDiagram(op.document).find((i) => i.severity === 'error');
        throw new OpError(
          {
            message: `the new document is not valid: ${problem ? `${problem.path}: ${problem.message}` : parsed.error.message}`,
            ...(problem?.fix ? { fix: problem.fix } : {}),
          },
          'document',
        );
      }
      const previous = clone(doc) as Plain;
      const target = doc as unknown as Plain;
      for (const key of Object.keys(target)) delete target[key];
      Object.assign(target, clone(parsed.data));
      return [{ op: 'replaceDocument', document: previous }];
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------------------------

function parseOps(input: unknown): { ops: Operation[] } | { issues: Issue[] } {
  if (!Array.isArray(input)) {
    return {
      issues: [
        {
          severity: 'error',
          code: 'invalid-operation',
          path: 'ops',
          message: 'ops must be a list of operations.',
          fix: 'Wrap the operation in [ ].',
        },
      ],
    };
  }
  const ops: Operation[] = [];
  const issues: Issue[] = [];
  input.forEach((raw, i) => {
    const parsed = OperationSchema.safeParse(raw);
    if (parsed.success) {
      ops.push(parsed.data);
      return;
    }
    for (const zi of parsed.error.issues) {
      const name = (raw as Plain | null)?.op;
      const unknownOp = zi.code === 'invalid_union_discriminator';
      const match =
        unknownOp && typeof name === 'string' ? closest(name, OPERATION_NAMES) : undefined;
      issues.push({
        severity: 'error',
        code: 'invalid-operation',
        path: formatPath(['ops', i, ...zi.path]),
        message: unknownOp
          ? `ops[${i}] has unknown operation ${JSON.stringify(name)}.${match ? ` Did you mean '${match}'?` : ''}`
          : `ops[${i}] (${String(name)}): ${formatPath(zi.path)} ${zi.message.toLowerCase()}.`,
        fix: unknownOp
          ? `Use one of: ${OPERATION_NAMES.join(', ')}.`
          : 'Check the operation against OperationSchema.',
      });
    }
  });
  return issues.length > 0 ? { issues } : { ops };
}

const issueKey = (issue: Issue) => `${issue.code}|${issue.message}`;

/**
 * Apply a list of operations to a document.
 *
 * Returns the new document plus the inverse operations that undo the whole batch. The batch is
 * rejected (ok: false, original document returned) if an operation can't be applied, or if the
 * result has errors the original document didn't have. Errors that already existed don't block
 * unrelated edits, so a half-fixed file can still be edited.
 *
 * `allowNewErrors` skips that last check. Undo and redo use it: they return to a state that
 * existed before, errors included, and refusing would leave the user stuck.
 */
export function applyOps(
  doc: DiagramDocument,
  ops: readonly Operation[] | unknown,
  options: ApplyOpsOptions = {},
): ApplyOpsResult {
  const reject = (issues: Issue[]): ApplyOpsResult => ({ ok: false, doc, inverseOps: [], issues });

  const parsed = parseOps(ops);
  if ('issues' in parsed) return reject(parsed.issues);

  const working = clone(doc) as Working;
  const inverseBatches: Operation[][] = [];
  for (const [i, op] of parsed.ops.entries()) {
    try {
      inverseBatches.push(applyOne(working, op));
    } catch (error) {
      if (!(error instanceof OpError)) throw error;
      return reject([
        {
          severity: 'error',
          code: 'invalid-operation',
          path: formatPath(['ops', i, ...(error.field ? [error.field] : [])]),
          ...error.issue,
          message: `ops[${i}] (${op.op}): ${error.issue.message} Nothing was changed.`,
        },
      ]);
    }
  }

  const result = normalizeDiagram(working);
  const issues = validateDiagram(result);
  const before = new Set(
    validateDiagram(doc)
      .filter((i) => i.severity === 'error')
      .map(issueKey),
  );
  const introduced = issues.filter((i) => i.severity === 'error' && !before.has(issueKey(i)));
  if (!options.allowNewErrors && hasErrors(introduced)) {
    return reject(
      introduced.map((issue) => ({ ...issue, message: `${issue.message} (Nothing was changed.)` })),
    );
  }

  return { ok: true, doc: result, inverseOps: inverseBatches.reverse().flat(), issues };
}
