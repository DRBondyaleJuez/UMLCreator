/**
 * Validation beyond the schema's shape checks: ids, references, allowed connections, stale pins
 * and flowchart structure. Every rule returns Issues with a path, a message and, where possible,
 * a concrete fix.
 */
import { DIAGRAM_TYPES } from './diagramTypes.js';
import { formatPath, type Issue } from './issues.js';
import {
  DiagramDocumentSchema,
  type DiagramDocument,
  type DiagramType,
  type FlowchartDocument,
  type Fragment,
  type MindmapDocument,
  type SequenceDocument,
  type TimelineDocument,
} from './schema.js';
import { schemaIssues } from './schemaIssues.js';
import { shortestPath } from './paths.js';
import { closest } from './suggest.js';

const mean = (match: string | undefined) => (match ? ` Did you mean '${match}'?` : '');

/**
 * Validate anything that claims to be a diagram document: first its shape (schema), then, if the
 * shape is right, the rules about how its parts fit together. Errors first, then warnings.
 */
export function validateDiagram(input: unknown): Issue[] {
  const parsed = DiagramDocumentSchema.safeParse(input);
  if (!parsed.success) return schemaIssues(parsed.error, input);
  return checkDocument(parsed.data);
}

/** The semantic rules, for a document that already matches the schema. */
export function checkDocument(doc: DiagramDocument): Issue[] {
  const issues: Issue[] = [
    ...checkDuplicateIds(doc),
    ...checkParents(doc),
    ...checkRelations(doc),
    ...checkSteps(doc),
    ...checkPins(doc),
    ...(TYPE_CHECKS[doc.type]?.(doc) ?? []),
  ];
  return [
    ...issues.filter((i) => i.severity === 'error'),
    ...issues.filter((i) => i.severity === 'warning'),
  ];
}

function checkDuplicateIds(doc: DiagramDocument): Issue[] {
  const issues: Issue[] = [];
  const seen = new Map<string, string>();
  const items = [
    ...doc.elements.map((el, i) => ({ id: el.id, path: formatPath(['elements', i, 'id']) })),
    ...doc.relations.map((rel, i) => ({ id: rel.id, path: formatPath(['relations', i, 'id']) })),
    ...fragmentsOf(doc).map((fr, i) => ({ id: fr.id, path: formatPath(['fragments', i, 'id']) })),
  ];
  for (const { id, path } of items) {
    const first = seen.get(id);
    if (first === undefined) {
      seen.set(id, path);
      continue;
    }
    issues.push({
      severity: 'error',
      code: 'duplicate-id',
      path,
      message: `id '${id}' is used twice (first at ${first}). Element and relation ids must be unique within a diagram.`,
      fix: `Rename this one, e.g. '${id}-2'.`,
    });
  }
  return issues;
}

/** `parent` must name a container of this type, the nesting rule must allow it, and no loops. */
function checkParents(doc: DiagramDocument): Issue[] {
  const issues: Issue[] = [];
  const info = DIAGRAM_TYPES[doc.type];
  const elements = new Map(doc.elements.map((el) => [el.id, el]));
  const containers = doc.elements
    .filter((el) => info.containerKinds.includes(el.kind))
    .map((el) => el.id);
  doc.elements.forEach((el, i) => {
    const parentId = 'parent' in el ? el.parent : undefined;
    if (parentId === undefined) return;
    const path = formatPath(['elements', i, 'parent']);
    const parent = elements.get(parentId);
    if (!parent) {
      const match = closest(parentId, containers);
      issues.push({
        severity: 'error',
        code: 'unknown-reference',
        path,
        message: `element '${el.id}' is inside '${parentId}', which doesn't exist.${mean(match)}`,
        fix: match
          ? `Change 'parent' to '${match}'.`
          : 'Remove `parent`, or add that container first.',
      });
      return;
    }
    if (!info.containerKinds.includes(parent.kind)) {
      issues.push({
        severity: 'error',
        code: 'invalid-nesting',
        path,
        message: `element '${el.id}' is inside '${parentId}', a ${parent.kind}, which can't contain other elements in a ${doc.type} diagram.`,
        fix: info.containerKinds.length
          ? `Put it inside a ${info.containerKinds.join(' or ')}, or remove \`parent\`.`
          : 'Remove `parent`: this diagram type has no containers.',
      });
      return;
    }
    const problem = info.checkParent(el.kind, parent.kind);
    if (problem) {
      issues.push({
        severity: 'error',
        code: 'invalid-nesting',
        path,
        message: `element '${el.id}' (${el.kind}) inside '${parentId}' (${parent.kind}): ${problem.message}`,
        ...(problem.fix ? { fix: problem.fix } : {}),
      });
      return;
    }
    // Walk up the chain; meeting the element again means a loop.
    const seen = new Set([el.id]);
    let current: string | undefined = parentId;
    while (current) {
      if (seen.has(current)) {
        issues.push({
          severity: 'error',
          code: 'invalid-nesting',
          path,
          message: `element '${el.id}' ends up inside itself (${[...seen, current].join(' → ')}).`,
          fix: 'Remove one `parent` in that chain.',
        });
        break;
      }
      seen.add(current);
      const next = elements.get(current);
      current = next && 'parent' in next ? next.parent : undefined;
    }
  });
  return issues;
}

function checkRelations(doc: DiagramDocument): Issue[] {
  const issues: Issue[] = [];
  const elements = new Map(doc.elements.map((el) => [el.id, el]));
  const elementIds = [...elements.keys()];
  const relationIds = new Set(doc.relations.map((rel) => rel.id));
  const rule = DIAGRAM_TYPES[doc.type].checkConnection;

  doc.relations.forEach((rel, i) => {
    let endsOk = true;
    for (const end of ['from', 'to'] as const) {
      const target = rel[end];
      if (elements.has(target)) continue;
      endsOk = false;
      const isRelation = relationIds.has(target);
      const match = closest(target, elementIds);
      issues.push({
        severity: 'error',
        code: 'unknown-reference',
        path: formatPath(['relations', i, end]),
        message: isRelation
          ? `relation '${rel.id}' ${end === 'from' ? 'starts at' : 'targets'} '${target}', which is a relation; relations must connect elements.`
          : `relation '${rel.id}' ${end === 'from' ? 'starts at' : 'targets'} '${target}', which doesn't exist.${mean(match)}`,
        fix: match
          ? `Change '${end}' to '${match}'.`
          : `Add an element with id '${target}', or point '${end}' at an existing element.`,
      });
    }
    if (!endsOk) return;
    const from = elements.get(rel.from)!;
    const to = elements.get(rel.to)!;
    const info = DIAGRAM_TYPES[doc.type];
    const container = [from, to].find((el) => info.containerKinds.includes(el.kind));
    if (container && !info.containersConnect) {
      issues.push({
        severity: 'error',
        code: 'invalid-connection',
        path: formatPath(['relations', i, container === from ? 'from' : 'to']),
        message: `relation '${rel.id}' connects to '${container.id}', a ${container.kind}; in a ${doc.type} diagram, lines connect the elements inside it.`,
        fix: `Point it at an element inside '${container.id}'.`,
      });
      return;
    }
    const problem = rule(rel.kind, from.kind, to.kind);
    if (problem) {
      issues.push({
        severity: 'error',
        code: 'invalid-connection',
        path: formatPath(['relations', i, 'kind']),
        message: `relation '${rel.id}' (${rel.kind}) from '${from.id}' to '${to.id}': ${problem.message}`,
        ...(problem.fix ? { fix: problem.fix } : {}),
      });
    }
  });
  return issues;
}

function checkSteps(doc: DiagramDocument): Issue[] {
  const issues: Issue[] = [];
  const elementIds = doc.elements.map((el) => el.id);
  const relationIds = doc.relations.map((rel) => rel.id);
  const ids = [...elementIds, ...relationIds];
  const known = new Set(ids);
  const relations = new Set(relationIds);
  const verbs = {
    show: 'shows',
    hide: 'hides',
    highlight: 'highlights',
    flow: 'flows',
    pulse: 'pulses',
  } as const;
  (doc.steps ?? []).forEach((step, i) => {
    for (const list of ['show', 'hide', 'highlight', 'flow', 'pulse'] as const) {
      (step[list] ?? []).forEach((ref, j) => {
        const path = formatPath(['steps', i, list, j]);
        if (!known.has(ref)) {
          const match = closest(ref, ids);
          issues.push({
            severity: 'error',
            code: 'unknown-reference',
            path,
            message: `step ${i + 1} ${verbs[list]} '${ref}', which is not an element or relation in this diagram.${mean(match)}`,
            fix: match
              ? `Replace it with '${match}'.`
              : `Remove '${ref}' from steps[${i}].${list}.`,
          });
        } else if (list === 'flow' && !relations.has(ref)) {
          issues.push({
            severity: 'error',
            code: 'invalid-step',
            path,
            message: `step ${i + 1} flows '${ref}', which is an element; only relations (lines) can flow.`,
            fix: `Use one of its relations, or move '${ref}' to steps[${i}].pulse.`,
          });
        }
      });
    }
    const route = step.highlightPath;
    if (!route) return;
    const ends = (['from', 'to'] as const).filter((end) => !elementIds.includes(route[end]));
    for (const end of ends) {
      const match = closest(route[end], elementIds);
      issues.push({
        severity: 'error',
        code: 'unknown-reference',
        path: formatPath(['steps', i, 'highlightPath', end]),
        message: `step ${i + 1} traces a path ${end} '${route[end]}', which is not an element in this diagram.${mean(match)}`,
        fix: match ? `Replace it with '${match}'.` : 'Use the ids of two elements.',
      });
    }
    if (ends.length === 0 && !shortestPath(doc, route.from, route.to)) {
      issues.push({
        severity: 'warning',
        code: 'no-path',
        path: formatPath(['steps', i, 'highlightPath']),
        message: `step ${i + 1} traces a path from '${route.from}' to '${route.to}', but no chain of relations connects them, so nothing is highlighted.`,
        fix: 'Pick two elements that are connected, or add the missing relation.',
      });
    }
  });
  return issues;
}

function checkPins(doc: DiagramDocument): Issue[] {
  const known = new Set(doc.elements.map((el) => el.id));
  return Object.keys(doc.layout?.pinned ?? {})
    .filter((id) => !known.has(id))
    .map((id) => ({
      severity: 'warning' as const,
      code: 'stale-pin' as const,
      path: formatPath(['layout', 'pinned', id]),
      message: `layout.pinned has a position for '${id}', which is not an element in this diagram.`,
      fix: `Remove the '${id}' entry from layout.pinned.`,
    }));
}

function fragmentsOf(doc: DiagramDocument): Fragment[] {
  return doc.type === 'sequence' ? (doc.fragments ?? []) : [];
}

/** Rules that only one diagram type has. */
const TYPE_CHECKS: Partial<Record<DiagramType, (doc: DiagramDocument) => Issue[]>> = {
  flowchart: (doc) => checkFlowchart(doc as FlowchartDocument),
  sequence: (doc) => checkFragments(doc as SequenceDocument),
  timeline: (doc) => checkTimeline(doc as TimelineDocument),
  mindmap: (doc) => checkMindmap(doc as MindmapDocument),
};

/** Tasks span start..end; milestones are one date; sections hold rows. */
function checkTimeline(doc: TimelineDocument): Issue[] {
  const issues: Issue[] = [];
  doc.elements.forEach((el, i) => {
    const path = (field: string) => formatPath(['elements', i, field]);
    if (el.kind === 'task') {
      for (const field of ['start', 'end'] as const) {
        if (el[field]) continue;
        issues.push({
          severity: 'error',
          code: 'invalid-timeline',
          path: path(field),
          message: `task '${el.id}' has no ${field} date, so it can't be placed on the timeline.`,
          fix: `Add ${field}: YYYY-MM-DD.`,
        });
      }
      if (el.start && el.end && el.end < el.start) {
        issues.push({
          severity: 'error',
          code: 'invalid-timeline',
          path: path('end'),
          message: `task '${el.id}' ends (${el.end}) before it starts (${el.start}).`,
          fix: 'Swap the dates.',
        });
      }
    }
    if (el.kind === 'milestone' && !el.start) {
      issues.push({
        severity: 'error',
        code: 'invalid-timeline',
        path: path('start'),
        message: `milestone '${el.id}' has no date.`,
        fix: 'Add start: YYYY-MM-DD (a milestone is a single day).',
      });
    }
    if (el.kind === 'section' && (el.start || el.end)) {
      issues.push({
        severity: 'warning',
        code: 'invalid-timeline',
        path: path('start'),
        message: `section '${el.id}' has dates; a section takes its span from its tasks.`,
        fix: 'Remove start and end from the section.',
      });
    }
  });
  return issues;
}

/** One root; every topic hangs from something. */
function checkMindmap(doc: MindmapDocument): Issue[] {
  const issues: Issue[] = [];
  const roots = doc.elements.map((el, i) => ({ el, i })).filter(({ el }) => el.kind === 'root');
  // An empty map is fine (just created); once it has topics, it needs its one root.
  if (roots.length !== 1 && doc.elements.length > 0) {
    issues.push({
      severity: 'error',
      code: 'invalid-tree',
      path: roots[1] ? formatPath(['elements', roots[1].i, 'kind']) : '$',
      message: `a mind map has exactly one root; this one has ${roots.length}.`,
      fix:
        roots.length === 0
          ? "Make the central idea kind 'root'."
          : "Make the others kind 'topic' with a parent.",
    });
  }
  doc.elements.forEach((el, i) => {
    if (el.kind === 'root' && el.parent) {
      issues.push({
        severity: 'error',
        code: 'invalid-tree',
        path: formatPath(['elements', i, 'parent']),
        message: `the root '${el.id}' can't have a parent; it is the centre.`,
        fix: 'Remove `parent`.',
      });
    }
    if (el.kind === 'topic' && !el.parent) {
      issues.push({
        severity: 'error',
        code: 'invalid-tree',
        path: formatPath(['elements', i]),
        message: `topic '${el.id}' has no parent, so it isn't connected to the map.`,
        fix: `Set parent to the root${roots[0] ? ` ('${roots[0].el.id}')` : ''} or another topic.`,
      });
    }
  });
  return issues;
}

/**
 * A fragment covers the messages from `from` to `to`, in document order; its `else` sections start
 * at messages inside that range, in order; and two fragments are either nested or apart.
 */
function checkFragments(doc: SequenceDocument): Issue[] {
  const issues: Issue[] = [];
  const order = new Map(doc.relations.map((rel, i) => [rel.id, i]));
  const messageIds = [...order.keys()];
  const ranges: { id: string; from: number; to: number; index: number }[] = [];
  (doc.fragments ?? []).forEach((fragment, i) => {
    let ok = true;
    for (const end of ['from', 'to'] as const) {
      if (order.has(fragment[end])) continue;
      ok = false;
      const match = closest(fragment[end], messageIds);
      issues.push({
        severity: 'error',
        code: 'unknown-reference',
        path: formatPath(['fragments', i, end]),
        message: `fragment '${fragment.id}' ${end === 'from' ? 'starts' : 'ends'} at '${fragment[end]}', which is not a message.${mean(match)}`,
        fix: match ? `Change '${end}' to '${match}'.` : `Use the id of a message (a relation).`,
      });
    }
    if (!ok) return;
    const from = order.get(fragment.from)!;
    const to = order.get(fragment.to)!;
    if (from > to) {
      issues.push({
        severity: 'error',
        code: 'invalid-fragment',
        path: formatPath(['fragments', i, 'to']),
        message: `fragment '${fragment.id}' ends at '${fragment.to}', which comes before its first message '${fragment.from}'.`,
        fix: "Swap 'from' and 'to'.",
      });
      return;
    }
    let previous = from;
    (fragment.else ?? []).forEach((section, j) => {
      const at = order.get(section.at);
      if (at === undefined || at <= previous || at > to) {
        issues.push({
          severity: 'error',
          code: 'invalid-fragment',
          path: formatPath(['fragments', i, 'else', j, 'at']),
          message: `section ${j + 2} of fragment '${fragment.id}' starts at '${section.at}', which must be a later message inside the fragment (after '${doc.relations[previous]!.id}', up to '${fragment.to}').`,
          fix: 'Point `at` at the first message of that section.',
        });
      } else previous = at;
    });
    ranges.push({ id: fragment.id, from, to, index: i });
  });
  for (const a of ranges) {
    for (const b of ranges) {
      if (a.index >= b.index) continue;
      const overlap = a.from <= b.to && b.from <= a.to;
      const nested = (a.from <= b.from && b.to <= a.to) || (b.from <= a.from && a.to <= b.to);
      const crosses = overlap && !nested;
      if (!crosses) continue;
      issues.push({
        severity: 'error',
        code: 'invalid-fragment',
        path: formatPath(['fragments', b.index]),
        message: `fragments '${a.id}' and '${b.id}' overlap without one containing the other.`,
        fix: 'Make one fragment end before the other starts, or put one entirely inside the other.',
      });
    }
  }
  return issues;
}

function checkFlowchart(doc: FlowchartDocument): Issue[] {
  const issues: Issue[] = [];
  doc.elements.forEach((el, i) => {
    if (el.kind !== 'decision') return;
    const outgoing = doc.relations
      .map((rel, index) => ({ rel, index }))
      .filter(({ rel }) => rel.from === el.id);
    if (outgoing.length < 2) {
      issues.push({
        severity: 'warning',
        code: 'flow-structure',
        path: formatPath(['elements', i]),
        message: `decision '${el.id}' has ${outgoing.length} outgoing flow${outgoing.length === 1 ? '' : 's'}; a decision normally branches into two or more.`,
        fix: 'Add a flow for each answer (e.g. "Sí" and "No"), or change the kind to process.',
      });
    }
    for (const { rel, index } of outgoing) {
      if (rel.label) continue;
      issues.push({
        severity: 'warning',
        code: 'flow-structure',
        path: formatPath(['relations', index, 'label']),
        message: `flow '${rel.id}' leaves decision '${el.id}' without a label, so readers can't tell which answer it is.`,
        fix: 'Add a label such as "Sí" or "No".',
      });
    }
  });
  return issues;
}
