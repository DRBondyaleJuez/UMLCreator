/**
 * Box geometry: how big each element must be to fit its text, and where the text goes inside.
 * The layout uses the sizes; the SVG renderer (and later the studio canvas) uses the same
 * geometry to draw, so what was measured is exactly what gets drawn and nothing is clipped.
 */
import type {
  ClassElement,
  DiagramDocument,
  DiagramElement,
  DiagramRelation,
  DiagramType,
} from '@diagram/core';
import type { LabelSize, LayoutSizes, Size } from '@diagram/layout';
import { FOLDER_TAB, NODE_DEPTH } from './svg.js';
import { measureLines, measureText, type FontWeight } from './text.js';
import type { Theme } from './theme.js';
import { elementVisual, relationVisual, type ElementVisual, type Shape } from './visual.js';

/** Labels in flowchart shapes wrap at this width, so boxes don't become long bars. */
export const MAX_LABEL_WIDTH = 200;

/** A small line of text above or below the name: «stereotype» or [technology]. */
export interface SmallLine {
  text: string;
  size: number;
  italic?: boolean;
}

export interface ShapeGeometry extends Size {
  kind: 'shape';
  shape: Exclude<Shape, 'class-box'>;
  /** Wrapped name lines. */
  lines: string[];
  fontSize: number;
  lineHeight: number;
  /** Name in bold (container titles). */
  bold: boolean;
  /** «stereotype» lines above the name, [technology] lines below it. */
  above: SmallLine[];
  below: SmallLine[];
  /** Where the text block goes, relative to the box; it is centred in it unless `align` says. */
  textBox: { x: number; y: number; width: number; height: number };
  align: 'center' | 'top-left';
  /** False for shapes that show no text (initial and final dots, fork bars). */
  showText: boolean;
}

export interface ClassSection {
  /** Top of the compartment, relative to the box. */
  top: number;
  height: number;
  lines: string[];
}

export interface ClassGeometry extends Size {
  kind: 'class';
  stereotype?: string;
  name: string;
  italicName: boolean;
  underlineName: boolean;
  headerHeight: number;
  /** Attributes, then methods. Empty when the class lists neither. */
  sections: ClassSection[];
  padding: number;
  nameSize: number;
  memberSize: number;
  memberLineHeight: number;
}

export type ElementGeometry = ShapeGeometry | ClassGeometry;

/** Splits text into lines no wider than `maxWidth`; a single long word keeps its own line. */
export function wrapText(
  text: string,
  maxWidth: number,
  style: { size: number; weight?: FontWeight },
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0]!;
  for (const word of words.slice(1)) {
    const candidate = `${current} ${word}`;
    if (measureText(candidate, style) <= maxWidth) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

/** Extra room above a container's title: a package's tab, a node's 3D top. */
export function containerOffset(shape: Shape): number {
  if (shape === 'folder') return FOLDER_TAB;
  if (shape === 'node3d') return NODE_DEPTH;
  return 0;
}

/** Height of the title strip at the top of a container. */
export function containerTitleHeight(theme: Theme): number {
  return Math.ceil(theme.font.size.md * theme.font.lineHeight + 2 * theme.space.sm);
}

function shapeGeometry(
  shape: Exclude<Shape, 'class-box'>,
  element: DiagramElement,
  visual: ElementVisual,
  theme: Theme,
): ShapeGeometry {
  const name = element.name;
  const fontSize = theme.font.size.md;
  const lineHeight = fontSize * theme.font.lineHeight;
  const bold = visual.container;
  const weight = bold ? 'bold' : 'regular';
  const lines = wrapText(name, MAX_LABEL_WIDTH, { size: fontSize, weight });
  const small = theme.font.size.sm;
  const stereotypeText =
    ('stereotype' in element && typeof element.stereotype === 'string'
      ? element.stereotype
      : undefined) ?? visual.impliedStereotype;
  const above: SmallLine[] = stereotypeText ? [{ text: `«${stereotypeText}»`, size: small }] : [];
  const technologyText =
    'technology' in element && typeof element.technology === 'string'
      ? element.technology
      : undefined;
  // C4 boxes say what they are ("[Container: React]") and show their description; others just
  // their technology.
  const below: SmallLine[] = visual.typeLabel
    ? [
        {
          text: `[${visual.typeLabel}${technologyText ? `: ${technologyText}` : ''}]`,
          size: small,
        },
        ...(visual.showDescription && element.description
          ? wrapText(element.description, MAX_LABEL_WIDTH, { size: small }).map((text) => ({
              text,
              size: small,
            }))
          : []),
      ]
    : technologyText
      ? [{ text: `[${technologyText}]`, size: small }]
      : [];
  const smallHeight = (list: SmallLine[]) =>
    list.reduce((sum, line) => sum + line.size * theme.font.lineHeight, 0);
  const textWidth = Math.max(
    measureLines(lines, { size: fontSize, weight }),
    ...[...above, ...below].map((line) => measureText(line.text, { size: line.size })),
  );
  const textHeight = lines.length * lineHeight + smallHeight(above) + smallHeight(below);
  const padX = theme.space.lg;
  const padY = theme.space.sm + 2;
  const minHeight = 44;
  let width: number;
  let height: number;
  let textBox: ShapeGeometry['textBox'] | undefined;
  let align: ShapeGeometry['align'] = 'center';
  let showText = true;
  switch (shape) {
    case 'ellipse':
      // Text of width tw and height th fits in an ellipse w × h when (tw/w)² + (th/h)² ≤ 1;
      // at 1/√2 of each axis it fits with room to spare.
      width = Math.max(textWidth * 1.42 + 12, 120);
      height = Math.max(textHeight * 1.42 + 10, 52);
      break;
    case 'actor': {
      // A stick figure with the name underneath.
      const figure = 48;
      width = Math.max(textWidth + 8, 64);
      height = figure + 6 + textHeight;
      textBox = { x: 0, y: figure + 6, width, height: textHeight };
      break;
    }
    case 'cylinder':
      width = Math.max(textWidth + 2 * padX, 110);
      height = Math.max(textHeight + 2 * padY + 14, 64);
      textBox = { x: 0, y: 14, width, height: height - 14 };
      break;
    case 'queue':
      width = Math.max(textWidth + 2 * padX + 24, 130);
      height = Math.max(textHeight + 2 * padY, minHeight);
      textBox = { x: 0, y: 0, width: width - 12, height };
      break;
    case 'component':
      // Room on the right for the UML component icon.
      width = Math.max(textWidth + 2 * padX + 22, 130);
      height = Math.max(textHeight + 2 * padY, 52);
      textBox = { x: 0, y: 0, width: width - 22, height };
      break;
    case 'gantt':
      // The bar's length comes from its dates; this width is for the names column.
      width = Math.ceil(textWidth + 2 * padX);
      height = 20;
      showText = false;
      break;
    case 'person': {
      // A head above a rounded body; the text goes in the body.
      const head = 26;
      width = Math.max(textWidth + 2 * padX, 130);
      height = head + Math.max(textHeight + 2 * padY, minHeight);
      textBox = { x: 0, y: head, width, height: height - head };
      break;
    }
    case 'document':
      // Room on the right for the folded corner.
      width = Math.max(textWidth + 2 * padX + 12, 120);
      height = Math.max(textHeight + 2 * padY, 52);
      break;
    case 'rounded':
      width = Math.max(textWidth + 2 * padX, 110);
      height = Math.max(textHeight + 2 * padY, minHeight);
      break;
    case 'dot':
      // Small symbols: the name is for tooltips and the source, not drawn.
      width = 24;
      height = 24;
      showText = false;
      break;
    case 'bullseye':
      width = 28;
      height = 28;
      showText = false;
      break;
    case 'bar':
      width = 110;
      height = 8;
      showText = false;
      break;
    case 'choice':
      width = 36;
      height = 36;
      showText = false;
      break;
    case 'frame':
    case 'lane':
    case 'folder':
    case 'node3d':
    case 'band': {
      // A container: its title strip; the layout makes it big enough for what's inside.
      // Packages have a tab above the title, nodes a 3D top.
      const offset = containerOffset(shape);
      const title = containerTitleHeight(theme) + smallHeight(above) + smallHeight(below);
      // Room on the right of the title for the studio's collapse button.
      width = Math.max(textWidth + 2 * theme.space.md + 28, 140);
      height = offset + title + theme.space.xl;
      textBox = { x: theme.space.md, y: offset, width: width - 2 * theme.space.md, height: title };
      align = 'top-left';
      break;
    }
    case 'rect':
      width = Math.max(textWidth + 2 * padX, 120);
      height = Math.max(textHeight + 2 * padY, minHeight);
      break;
    case 'pill':
      height = Math.max(textHeight + 2 * padY, minHeight);
      width = Math.max(textWidth + 2 * padX + height / 2, 100);
      break;
    case 'parallelogram':
      height = Math.max(textHeight + 2 * padY, minHeight);
      // Each slanted side takes up to 0.35 × height of horizontal room.
      width = Math.max(textWidth + 2 * padX + 0.7 * height, 120);
      break;
    case 'diamond':
      // Text of width tw and height th fits in a diamond w × h when tw/w + th/h ≤ 1;
      // giving width 60% and height 40% of that budget keeps diamonds wide and low.
      width = Math.max((textWidth + 8) / 0.6, 110);
      height = Math.max((textHeight + 4) / 0.4, 56);
      break;
  }
  width = Math.ceil(width);
  height = Math.ceil(height);
  return {
    kind: 'shape',
    shape,
    lines,
    fontSize,
    lineHeight,
    bold,
    above,
    below,
    textBox: textBox ?? { x: 0, y: 0, width, height },
    align,
    showText,
    width,
    height,
  };
}

function classGeometry(type: DiagramType, element: ClassElement, theme: Theme): ClassGeometry {
  const visual = elementVisual(type, element.kind);
  const padding = theme.space.md;
  const nameSize = theme.font.size.md;
  const stereotypeSize = theme.font.size.sm;
  const memberSize = theme.font.size.sm;
  const memberLineHeight = memberSize * theme.font.lineHeight;
  const stereotypeText = element.stereotype ?? visual.impliedStereotype;
  const stereotype = stereotypeText ? `«${stereotypeText}»` : undefined;
  const attributes = element.attributes ?? [];
  const methods = element.methods ?? [];

  const headerPadY = theme.space.sm;
  const headerHeight =
    headerPadY * 2 +
    nameSize * theme.font.lineHeight +
    (stereotype ? stereotypeSize * theme.font.lineHeight : 0);

  const sectionPadY = theme.space.xs + 2;
  const emptySection = theme.space.md;
  const sections: ClassSection[] = [];
  if (attributes.length > 0 || methods.length > 0) {
    let top = headerHeight;
    // Objects and tables have one list (slots, columns), not attributes and methods.
    for (const lines of visual.singleCompartment ? [attributes] : [attributes, methods]) {
      const height =
        lines.length > 0 ? lines.length * memberLineHeight + 2 * sectionPadY : emptySection;
      sections.push({ top, height, lines: [...lines] });
      top += height;
    }
  }

  const textWidth = Math.max(
    measureText(element.name, { size: nameSize, weight: 'bold' }),
    stereotype ? measureText(stereotype, { size: stereotypeSize }) : 0,
    measureLines([...attributes, ...methods], { size: memberSize }),
  );
  const height =
    sections.length > 0 ? sections.at(-1)!.top + sections.at(-1)!.height : headerHeight;
  return {
    kind: 'class',
    ...(stereotype ? { stereotype } : {}),
    name: element.name,
    italicName: visual.italicName,
    underlineName: visual.underlineName,
    headerHeight,
    sections,
    padding,
    nameSize,
    memberSize,
    memberLineHeight,
    width: Math.ceil(Math.max(textWidth + 2 * padding, 120)),
    height: Math.ceil(height),
  };
}

/** Size and inner layout of one element. */
export function elementGeometry(
  type: DiagramType,
  element: DiagramElement,
  theme: Theme,
): ElementGeometry {
  const visual = elementVisual(type, element.kind);
  // Only class diagrams use class boxes, so the element is a class element here.
  if (visual.shape === 'class-box') return classGeometry(type, element as ClassElement, theme);
  return shapeGeometry(visual.shape, element, visual, theme);
}

/**
 * The text in the middle of a line: its label (or the kind's implied one, like «include»), with
 * its technology in brackets when it has one ("consulta [JDBC]").
 */
export function relationCenterText(
  type: DiagramType,
  relation: DiagramRelation,
): string | undefined {
  const label = relation.label ?? relationVisual(type, relation.kind).impliedLabel;
  const technology =
    'technology' in relation && typeof relation.technology === 'string'
      ? `[${relation.technology}]`
      : undefined;
  const text = [label, technology].filter(Boolean).join(' ');
  return text || undefined;
}

/** Font sizes for line labels: the middle label, and multiplicities at the ends. */
export function labelFontSizes(theme: Theme): { center: number; end: number } {
  return { center: theme.font.size.sm, end: theme.font.size.xs };
}

/**
 * Sizes of a relation's labels: its `label` (or the kind's implied one, like «include») in the
 * middle, multiplicities at the ends.
 */
export function relationLabelSizes(
  relation: DiagramRelation,
  theme: Theme,
  type?: DiagramType,
): LabelSize[] {
  const fonts = labelFontSizes(theme);
  const labels: LabelSize[] = [];
  const add = (position: LabelSize['position'], text: string, size: number, pad: number) =>
    labels.push({
      position,
      text,
      width: Math.ceil(measureText(text, { size }) + 2 * pad),
      height: Math.ceil(size * theme.font.lineHeight + pad),
    });
  const center = type ? relationCenterText(type, relation) : relation.label;
  if (center) add('center', center, fonts.center, 4);
  if ('multiplicity' in relation && relation.multiplicity) {
    if (relation.multiplicity.from) add('tail', relation.multiplicity.from, fonts.end, 3);
    if (relation.multiplicity.to) add('head', relation.multiplicity.to, fonts.end, 3);
  }
  return labels;
}

/** Everything the layout needs to know about sizes, measured with `theme`. */
export function measureDocument(doc: DiagramDocument, theme: Theme): LayoutSizes {
  const elements: Record<string, Size> = {};
  for (const element of doc.elements) {
    const geometry = elementGeometry(doc.type, element, theme);
    const { width, height } = geometry;
    // Containers: the elements inside start below the title (and tab, or 3D top).
    const paddingTop =
      geometry.kind === 'shape' && geometry.align === 'top-left'
        ? Math.ceil(geometry.textBox.y + geometry.textBox.height)
        : undefined;
    elements[element.id] = paddingTop ? { width, height, paddingTop } : { width, height };
  }
  const labels: Record<string, LabelSize[]> = {};
  for (const relation of doc.relations) {
    const sizes = relationLabelSizes(relation, theme, doc.type);
    if (sizes.length > 0) labels[relation.id] = sizes;
  }
  return { elements, labels };
}
