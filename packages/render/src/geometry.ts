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
import { measureLines, measureText, type FontWeight } from './text.js';
import type { Theme } from './theme.js';
import { elementVisual, type Shape } from './visual.js';

/** Labels in flowchart shapes wrap at this width, so boxes don't become long bars. */
export const MAX_LABEL_WIDTH = 200;

export interface ShapeGeometry extends Size {
  kind: 'shape';
  shape: Exclude<Shape, 'class-box'>;
  /** Wrapped label lines, drawn centred. */
  lines: string[];
  fontSize: number;
  lineHeight: number;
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

function shapeGeometry(
  shape: Exclude<Shape, 'class-box'>,
  name: string,
  theme: Theme,
): ShapeGeometry {
  const fontSize = theme.font.size.md;
  const lineHeight = fontSize * theme.font.lineHeight;
  const lines = wrapText(name, MAX_LABEL_WIDTH, { size: fontSize });
  const textWidth = measureLines(lines, { size: fontSize });
  const textHeight = lines.length * lineHeight;
  const padX = theme.space.lg;
  const padY = theme.space.sm + 2;
  const minHeight = 44;
  let width: number;
  let height: number;
  switch (shape) {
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
  return {
    kind: 'shape',
    shape,
    lines,
    fontSize,
    lineHeight,
    width: Math.ceil(width),
    height: Math.ceil(height),
  };
}

function classGeometry(element: ClassElement, theme: Theme): ClassGeometry {
  const visual = elementVisual('class', element.kind);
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
    for (const lines of [attributes, methods]) {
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
  if (visual.shape === 'class-box') return classGeometry(element as ClassElement, theme);
  return shapeGeometry(visual.shape, element.name, theme);
}

/** Font sizes for line labels: the middle label, and multiplicities at the ends. */
export function labelFontSizes(theme: Theme): { center: number; end: number } {
  return { center: theme.font.size.sm, end: theme.font.size.xs };
}

/** Sizes of a relation's labels: its `label` in the middle, multiplicities at the ends. */
export function relationLabelSizes(relation: DiagramRelation, theme: Theme): LabelSize[] {
  const fonts = labelFontSizes(theme);
  const labels: LabelSize[] = [];
  const add = (position: LabelSize['position'], text: string, size: number, pad: number) =>
    labels.push({
      position,
      text,
      width: Math.ceil(measureText(text, { size }) + 2 * pad),
      height: Math.ceil(size * theme.font.lineHeight + pad),
    });
  if (relation.label) add('center', relation.label, fonts.center, 4);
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
    const { width, height } = elementGeometry(doc.type, element, theme);
    elements[element.id] = { width, height };
  }
  const labels: Record<string, LabelSize[]> = {};
  for (const relation of doc.relations) {
    const sizes = relationLabelSizes(relation, theme);
    if (sizes.length > 0) labels[relation.id] = sizes;
  }
  return { elements, labels };
}
