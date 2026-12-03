/**
 * Registry of diagram types: for each `type`, its element kinds, relation kinds and schemas.
 *
 * Code that must handle "any diagram type" (validation, edit operations, the CLI's `types`
 * command, the studio palette) reads this table instead of hard-coding type names.
 */
import type { z } from 'zod';
import {
  CLASS_ELEMENT_KINDS,
  CLASS_RELATION_KINDS,
  ClassDocumentSchema,
  ClassElementSchema,
  ClassRelationSchema,
  FLOWCHART_ELEMENT_KINDS,
  FLOWCHART_RELATION_KINDS,
  FlowchartDocumentSchema,
  FlowchartElementSchema,
  FlowchartRelationSchema,
  COMPONENT_ELEMENT_KINDS,
  COMPONENT_RELATION_KINDS,
  ComponentDocumentSchema,
  ComponentElementSchema,
  ComponentRelationSchema,
  USECASE_ELEMENT_KINDS,
  USECASE_RELATION_KINDS,
  UsecaseDocumentSchema,
  UsecaseElementSchema,
  UsecaseRelationSchema,
  SEQUENCE_ELEMENT_KINDS,
  SEQUENCE_RELATION_KINDS,
  SequenceDocumentSchema,
  SequenceElementSchema,
  SequenceRelationSchema,
  ACTIVITY_ELEMENT_KINDS,
  ACTIVITY_RELATION_KINDS,
  ActivityDocumentSchema,
  ActivityElementSchema,
  ActivityRelationSchema,
  STATE_ELEMENT_KINDS,
  STATE_RELATION_KINDS,
  StateDocumentSchema,
  StateElementSchema,
  StateRelationSchema,
  PACKAGE_ELEMENT_KINDS,
  PACKAGE_RELATION_KINDS,
  PackageDocumentSchema,
  PackageElementSchema,
  PackageRelationSchema,
  DEPLOYMENT_ELEMENT_KINDS,
  DEPLOYMENT_RELATION_KINDS,
  DeploymentDocumentSchema,
  DeploymentElementSchema,
  DeploymentRelationSchema,
  OBJECT_ELEMENT_KINDS,
  OBJECT_RELATION_KINDS,
  ObjectDocumentSchema,
  ObjectElementSchema,
  ObjectRelationSchema,
  ER_ELEMENT_KINDS,
  ER_RELATION_KINDS,
  ErDocumentSchema,
  ErElementSchema,
  ErRelationSchema,
  C4_ELEMENT_KINDS,
  C4_RELATION_KINDS,
  C4DocumentSchema,
  C4ElementSchema,
  C4RelationSchema,
  TIMELINE_ELEMENT_KINDS,
  TIMELINE_RELATION_KINDS,
  TimelineDocumentSchema,
  TimelineElementSchema,
  TimelineRelationSchema,
  MINDMAP_ELEMENT_KINDS,
  MINDMAP_RELATION_KINDS,
  MindmapDocumentSchema,
  MindmapElementSchema,
  MindmapRelationSchema,
  type DiagramType,
} from './schema.js';

/** Why a relation kind can't connect two element kinds, and what to do instead. */
export interface ConnectionProblem {
  message: string;
  fix?: string;
}

/** Returns a problem when `relationKind` may not go from a `fromKind` to a `toKind` element. */
export type ConnectionRule = (
  relationKind: string,
  fromKind: string,
  toKind: string,
) => ConnectionProblem | null;

/** Returns a problem when an element of `kind` may not sit inside a `parentKind` container. */
export type ParentRule = (kind: string, parentKind: string) => ConnectionProblem | null;

/**
 * How a type is laid out: `graph` types use ELK (boxes and lines); the others have their own
 * layout in packages/layout because their geometry means something (time, order, a tree).
 */
export type LayoutFamily = 'graph' | 'lanes' | 'sequence' | 'timeline' | 'mindmap';

export interface DiagramTypeInfo {
  type: DiagramType;
  label: string;
  description: string;
  elementKinds: readonly string[];
  relationKinds: readonly string[];
  /** Element kinds that can contain others through `parent` (groups, systems, lanes...). */
  containerKinds: readonly string[];
  /** May relations start or end at a container? (A package depends on a package: yes.) */
  containersConnect: boolean;
  layout: LayoutFamily;
  /** Main direction when the file doesn't say. */
  defaultDirection: 'down' | 'right';
  documentSchema: z.ZodTypeAny;
  elementSchema: z.ZodTypeAny;
  relationSchema: z.ZodTypeAny;
  checkConnection: ConnectionRule;
  checkParent: ParentRule;
}

const anyParent: ParentRule = () => null;

const flowchartConnection: ConnectionRule = (_relation, fromKind, toKind) => {
  if (toKind === 'start') {
    return {
      message: 'a flow cannot go into a start element; start is where the process begins.',
      fix: 'Point the flow at a process or decision, or change the target to a process.',
    };
  }
  if (fromKind === 'end') {
    return {
      message: 'a flow cannot leave an end element; end is where the process finishes.',
      fix: 'Change the source element to a process, or remove this flow.',
    };
  }
  return null;
};

const classConnection: ConnectionRule = (relation, fromKind, toKind) => {
  const isType = (kind: string) => kind === 'class' || kind === 'abstract';
  if (relation === 'inheritance') {
    if (fromKind === 'enum' || toKind === 'enum') {
      return {
        message: 'an enum cannot take part in inheritance.',
        fix: "Use 'dependency' or 'association'.",
      };
    }
    if (isType(fromKind) && toKind === 'interface') {
      return {
        message: `a ${fromKind} does not inherit from an interface; it implements it.`,
        fix: "Change the kind to 'realization'.",
      };
    }
    if (fromKind === 'interface' && isType(toKind)) {
      return {
        message: `an interface cannot inherit from a ${toKind}.`,
        fix: 'Point it at another interface, or swap the direction.',
      };
    }
  }
  if (relation === 'realization') {
    if (toKind !== 'interface') {
      return {
        message: `realization must point to an interface, but the target is a ${toKind}.`,
        fix: "Use 'inheritance' to extend a class, or change the target to an interface.",
      };
    }
    if (fromKind === 'interface') {
      return {
        message: 'an interface does not implement another interface; it extends it.',
        fix: "Change the kind to 'inheritance'.",
      };
    }
  }
  return null;
};

const usecaseConnection: ConnectionRule = (relation, fromKind, toKind) => {
  if (relation === 'association') {
    const pair = new Set([fromKind, toKind]);
    if (!(pair.has('actor') && pair.has('usecase'))) {
      return {
        message: 'an association links an actor with a use case.',
        fix: "Use 'include' or 'extend' between use cases, or 'generalization' between actors.",
      };
    }
  }
  if (
    (relation === 'include' || relation === 'extend') &&
    (fromKind !== 'usecase' || toKind !== 'usecase')
  ) {
    return {
      message: `${relation} goes from one use case to another.`,
      fix: "Use 'association' between an actor and a use case.",
    };
  }
  if (relation === 'generalization' && fromKind !== toKind) {
    return {
      message: 'generalization links two actors or two use cases, not one of each.',
      fix: "Use 'association' between an actor and a use case.",
    };
  }
  return null;
};

const usecaseParent: ParentRule = (kind) =>
  kind === 'actor'
    ? {
        message: 'actors are outside the system: they use it.',
        fix: 'Remove `parent` from the actor.',
      }
    : null;

const anyConnection: ConnectionRule = () => null;

/** C4 levels: containers and databases live in a system, components in a container. */
const C4_PARENTS: Record<string, string[]> = {
  container: ['system'],
  database: ['system', 'container'],
  component: ['container'],
};
const c4Parent: ParentRule = (kind, parentKind) => {
  const allowed = C4_PARENTS[kind];
  if (!allowed) {
    return {
      message: `a ${kind} is at the top level of a C4 model; it can't be inside a ${parentKind}.`,
      fix: 'Remove `parent`.',
    };
  }
  return allowed.includes(parentKind)
    ? null
    : {
        message: `a ${kind} belongs inside a ${allowed.join(' or ')}, not a ${parentKind}.`,
        fix: `Set \`parent\` to a ${allowed.join(' or ')}.`,
      };
};

/** Nothing flows into a start node or out of an end node (activity and state diagrams). */
const startEndConnection =
  (line: string): ConnectionRule =>
  (_relation, fromKind, toKind) => {
    if (toKind === 'initial') {
      return {
        message: `a ${line} cannot go into the initial node; that is where everything starts.`,
        fix: 'Point it at another node.',
      };
    }
    if (fromKind === 'final') {
      return {
        message: `a ${line} cannot leave a final node; that is where everything ends.`,
        fix: 'Start it from another node, or remove it.',
      };
    }
    return null;
  };

/** The settings most types share; each entry below overrides what differs. */
const graphDefaults = {
  containerKinds: [] as readonly string[],
  containersConnect: false,
  layout: 'graph' as LayoutFamily,
  defaultDirection: 'down' as const,
  checkConnection: anyConnection,
  checkParent: anyParent,
};

export const DIAGRAM_TYPES: Record<DiagramType, DiagramTypeInfo> = {
  flowchart: {
    ...graphDefaults,
    type: 'flowchart',
    label: 'Flowchart',
    description: 'A process as steps and decisions connected by flows.',
    elementKinds: FLOWCHART_ELEMENT_KINDS,
    relationKinds: FLOWCHART_RELATION_KINDS,
    documentSchema: FlowchartDocumentSchema,
    elementSchema: FlowchartElementSchema,
    relationSchema: FlowchartRelationSchema,
    checkConnection: flowchartConnection,
  },
  class: {
    ...graphDefaults,
    type: 'class',
    label: 'Class diagram',
    description: 'UML classes with attributes and methods, and how they relate.',
    elementKinds: CLASS_ELEMENT_KINDS,
    relationKinds: CLASS_RELATION_KINDS,
    documentSchema: ClassDocumentSchema,
    elementSchema: ClassElementSchema,
    relationSchema: ClassRelationSchema,
    checkConnection: classConnection,
  },
  usecase: {
    ...graphDefaults,
    type: 'usecase',
    label: 'Use case diagram',
    description: 'Who uses a system (actors) and what they can do with it (use cases).',
    elementKinds: USECASE_ELEMENT_KINDS,
    relationKinds: USECASE_RELATION_KINDS,
    containerKinds: ['system'],
    defaultDirection: 'right',
    documentSchema: UsecaseDocumentSchema,
    elementSchema: UsecaseElementSchema,
    relationSchema: UsecaseRelationSchema,
    checkConnection: usecaseConnection,
    checkParent: usecaseParent,
  },
  component: {
    ...graphDefaults,
    type: 'component',
    label: 'Component diagram',
    description:
      'The parts of a system (services, apps, databases) and which ones depend on which.',
    elementKinds: COMPONENT_ELEMENT_KINDS,
    relationKinds: COMPONENT_RELATION_KINDS,
    containerKinds: ['group'],
    documentSchema: ComponentDocumentSchema,
    elementSchema: ComponentElementSchema,
    relationSchema: ComponentRelationSchema,
  },
  sequence: {
    ...graphDefaults,
    type: 'sequence',
    label: 'Sequence diagram',
    description:
      'Messages between participants over time: who calls whom, in what order, with fragments (alt, loop, opt, par).',
    elementKinds: SEQUENCE_ELEMENT_KINDS,
    relationKinds: SEQUENCE_RELATION_KINDS,
    layout: 'sequence',
    defaultDirection: 'right',
    documentSchema: SequenceDocumentSchema,
    elementSchema: SequenceElementSchema,
    relationSchema: SequenceRelationSchema,
  },
  activity: {
    ...graphDefaults,
    type: 'activity',
    label: 'Activity diagram',
    description:
      'A workflow: actions, decisions, parallel branches (fork/join), optionally in swimlanes per role.',
    elementKinds: ACTIVITY_ELEMENT_KINDS,
    relationKinds: ACTIVITY_RELATION_KINDS,
    containerKinds: ['lane'],
    layout: 'lanes',
    documentSchema: ActivityDocumentSchema,
    elementSchema: ActivityElementSchema,
    relationSchema: ActivityRelationSchema,
    checkConnection: startEndConnection('flow'),
    checkParent: (kind) =>
      kind === 'lane'
        ? {
            message: 'lanes sit side by side, not inside each other.',
            fix: 'Remove `parent` from the lane.',
          }
        : null,
  },
  state: {
    ...graphDefaults,
    type: 'state',
    label: 'State machine',
    description: 'The states something goes through and the events that move it between them.',
    elementKinds: STATE_ELEMENT_KINDS,
    relationKinds: STATE_RELATION_KINDS,
    containerKinds: ['composite'],
    containersConnect: true,
    defaultDirection: 'right',
    documentSchema: StateDocumentSchema,
    elementSchema: StateElementSchema,
    relationSchema: StateRelationSchema,
    checkConnection: startEndConnection('transition'),
  },
  package: {
    ...graphDefaults,
    type: 'package',
    label: 'Package diagram',
    description:
      'How code is organised into packages (modules, namespaces) and which depend on which.',
    elementKinds: PACKAGE_ELEMENT_KINDS,
    relationKinds: PACKAGE_RELATION_KINDS,
    containerKinds: ['package'],
    containersConnect: true,
    documentSchema: PackageDocumentSchema,
    elementSchema: PackageElementSchema,
    relationSchema: PackageRelationSchema,
  },
  deployment: {
    ...graphDefaults,
    type: 'deployment',
    label: 'Deployment diagram',
    description:
      'Where software runs: servers, devices and runtimes, what is deployed on them, how they talk.',
    elementKinds: DEPLOYMENT_ELEMENT_KINDS,
    relationKinds: DEPLOYMENT_RELATION_KINDS,
    containerKinds: ['node', 'device', 'environment'],
    containersConnect: true,
    defaultDirection: 'right',
    documentSchema: DeploymentDocumentSchema,
    elementSchema: DeploymentElementSchema,
    relationSchema: DeploymentRelationSchema,
  },
  object: {
    ...graphDefaults,
    type: 'object',
    label: 'Object diagram',
    description:
      'A snapshot of concrete objects (instances of classes) and the links between them.',
    elementKinds: OBJECT_ELEMENT_KINDS,
    relationKinds: OBJECT_RELATION_KINDS,
    documentSchema: ObjectDocumentSchema,
    elementSchema: ObjectElementSchema,
    relationSchema: ObjectRelationSchema,
  },
  er: {
    ...graphDefaults,
    type: 'er',
    label: 'Entity-relationship diagram',
    description:
      "Database tables (entities), their columns, and how rows relate (crow's-foot notation).",
    elementKinds: ER_ELEMENT_KINDS,
    relationKinds: ER_RELATION_KINDS,
    defaultDirection: 'right',
    documentSchema: ErDocumentSchema,
    elementSchema: ErElementSchema,
    relationSchema: ErRelationSchema,
  },
  c4: {
    ...graphDefaults,
    type: 'c4',
    label: 'C4 model',
    description:
      'Software architecture at three zoom levels in one model: systems and people, the containers inside a system, the components inside a container.',
    elementKinds: C4_ELEMENT_KINDS,
    relationKinds: C4_RELATION_KINDS,
    containerKinds: ['system', 'container'],
    containersConnect: true,
    documentSchema: C4DocumentSchema,
    elementSchema: C4ElementSchema,
    relationSchema: C4RelationSchema,
    checkParent: c4Parent,
  },
  timeline: {
    ...graphDefaults,
    type: 'timeline',
    label: 'Timeline',
    description:
      'A plan over time (Gantt): tasks with start and end dates, milestones, sections and dependencies.',
    elementKinds: TIMELINE_ELEMENT_KINDS,
    relationKinds: TIMELINE_RELATION_KINDS,
    containerKinds: ['section'],
    layout: 'timeline',
    defaultDirection: 'right',
    documentSchema: TimelineDocumentSchema,
    elementSchema: TimelineElementSchema,
    relationSchema: TimelineRelationSchema,
    checkParent: (kind) =>
      kind === 'section'
        ? {
            message: 'sections are rows of the timeline, not inside each other.',
            fix: 'Remove `parent`.',
          }
        : null,
  },
  mindmap: {
    ...graphDefaults,
    type: 'mindmap',
    label: 'Mind map',
    description: 'Ideas branching from one central topic; the tree comes from `parent`.',
    elementKinds: MINDMAP_ELEMENT_KINDS,
    relationKinds: MINDMAP_RELATION_KINDS,
    containerKinds: ['root', 'topic'],
    containersConnect: true,
    layout: 'mindmap',
    defaultDirection: 'right',
    documentSchema: MindmapDocumentSchema,
    elementSchema: MindmapElementSchema,
    relationSchema: MindmapRelationSchema,
  },
};

export const DIAGRAM_TYPE_NAMES = Object.keys(DIAGRAM_TYPES) as DiagramType[];

export function isDiagramType(value: unknown): value is DiagramType {
  return typeof value === 'string' && Object.hasOwn(DIAGRAM_TYPES, value);
}
