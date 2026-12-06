/**
 * draw.io export: `dstudio export --format drawio`. Writes uncompressed mxGraph XML (the format
 * draw.io, diagrams.net and Confluence's draw.io plugin open) with one vertex cell per element and
 * one edge cell per relation. Positions come from the same layout the SVG renderer uses, so the
 * drawing looks like the SVG. The output is deterministic: ids come from the diagram, there are
 * no timestamps.
 *
 * Containers (groups, boundaries) are drawn first and children are not nested inside them: every
 * cell sits on the page with absolute coordinates, which keeps the cell ids simple.
 */
import {
  c4View,
  type DiagramDocument,
  type DiagramElement,
  type DiagramRelation,
} from '@diagram/core';
import { layoutDiagram, type LayoutResult, type Rect } from '@diagram/layout';
import {
  drawingOrder,
  elementVisual,
  escapeXml,
  getTheme,
  measureDocument,
  relationVisual,
  type Marker,
  type Shape,
} from '@diagram/render';

/** Cell ids are prefixed so they can never collide with draw.io's reserved "0" and "1". */
export const drawioElementId = (id: string) => `el-${id}`;
export const drawioRelationId = (id: string) => `rel-${id}`;

/** draw.io styles for the shapes that have one; everything else is a plain box. */
const SHAPE_STYLE: Partial<Record<Shape, string>> = {
  pill: 'rounded=1;arcSize=50',
  rounded: 'rounded=1',
  rect: 'rounded=0',
  diamond: 'rhombus',
  choice: 'rhombus',
  parallelogram: 'shape=parallelogram;perimeter=parallelogramPerimeter',
  ellipse: 'ellipse',
  actor: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top',
  person: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top',
  cylinder: 'shape=cylinder3;boundedLbl=1',
  component: 'shape=component',
  folder: 'shape=folder',
  document: 'shape=document',
  dot: 'ellipse;fillColor=#000000',
  bullseye: 'ellipse;double=1',
  bar: 'rounded=0;fillColor=#000000',
};

const ARROWS: Record<Marker, string> = {
  none: 'none',
  arrow: 'classic;{fill}=1',
  'open-arrow': 'open;{fill}=0',
  'hollow-triangle': 'block;{fill}=0',
  'filled-diamond': 'diamond;{fill}=1',
  'hollow-diamond': 'diamond;{fill}=0',
  'er-one': 'ERmandOne;{fill}=0',
  'er-zero-one': 'ERzeroToOne;{fill}=0',
  'er-one-many': 'ERoneToMany;{fill}=0',
  'er-zero-many': 'ERzeroToMany;{fill}=0',
};

const arrowStyle = (side: 'start' | 'end', marker: Marker) =>
  `${side}Arrow=${ARROWS[marker].replace('{fill}', `${side}Fill`)}`;

const int = (n: number) => String(Math.round(n));

function vertex(element: DiagramElement, doc: DiagramDocument, box: Rect, origin: Rect): string {
  const visual = elementVisual(doc.type, element.kind);
  const style = [
    SHAPE_STYLE[visual.shape] ?? 'rounded=0',
    'whiteSpace=wrap',
    'html=1',
    ...(visual.dashedBorder ? ['dashed=1'] : []),
    ...(visual.italicName ? ['fontStyle=2'] : []),
    ...(visual.container ? ['verticalAlign=top', 'fillColor=none'] : []),
  ].join(';');
  return (
    `        <mxCell id="${escapeXml(drawioElementId(element.id))}" value="${escapeXml(element.name)}" ` +
    `style="${style};" vertex="1" parent="1">\n` +
    `          <mxGeometry x="${int(box.x - origin.x)}" y="${int(box.y - origin.y)}" ` +
    `width="${int(box.width)}" height="${int(box.height)}" as="geometry" />\n` +
    `        </mxCell>\n`
  );
}

function edge(
  doc: DiagramDocument,
  relation: DiagramRelation,
  layout: LayoutResult,
  origin: Rect,
  nodeIds: Set<string>,
): string {
  const visual = relationVisual(doc.type, relation.kind);
  const route = layout.edges[relation.id];
  const style = [
    'html=1',
    ...(visual.dashed ? ['dashed=1'] : []),
    arrowStyle('start', visual.startMarker),
    arrowStyle('end', visual.endMarker),
  ].join(';');
  const label = relation.label ?? visual.impliedLabel ?? '';
  const bends = (route?.points ?? []).slice(1, -1);
  const geometry = bends.length
    ? `          <mxGeometry relative="1" as="geometry">\n            <Array as="points">\n` +
      bends
        .map(
          (p) =>
            `              <mxPoint x="${int(p.x - origin.x)}" y="${int(p.y - origin.y)}" />\n`,
        )
        .join('') +
      `            </Array>\n          </mxGeometry>\n`
    : `          <mxGeometry relative="1" as="geometry" />\n`;
  const ends =
    (nodeIds.has(relation.from) ? ` source="${escapeXml(drawioElementId(relation.from))}"` : '') +
    (nodeIds.has(relation.to) ? ` target="${escapeXml(drawioElementId(relation.to))}"` : '');
  return (
    `        <mxCell id="${escapeXml(drawioRelationId(relation.id))}" value="${escapeXml(label)}" ` +
    `style="${style};" edge="1" parent="1"${ends}>\n` +
    geometry +
    `        </mxCell>\n`
  );
}

/** The diagram as draw.io XML. */
export async function exportDrawio(doc: DiagramDocument): Promise<string> {
  const shown = doc.type === 'c4' ? c4View(doc) : doc;
  const theme = getTheme(shown.style?.theme);
  const layout = await layoutDiagram(shown, measureDocument(shown, theme));
  const origin = layout.bounds;
  const placed = drawingOrder(shown).filter((element) => layout.nodes[element.id]);
  const nodeIds = new Set(placed.map((element) => element.id));
  const cells =
    placed.map((e) => vertex(e, shown, layout.nodes[e.id]!, origin)).join('') +
    shown.relations.map((r) => edge(shown, r, layout, origin, nodeIds)).join('');
  return (
    `<mxfile>\n` +
    `  <diagram id="${escapeXml(shown.id)}" name="${escapeXml(shown.title)}">\n` +
    `    <mxGraphModel grid="1" gridSize="10" page="0">\n` +
    `      <root>\n` +
    `        <mxCell id="0" />\n` +
    `        <mxCell id="1" parent="0" />\n` +
    cells +
    `      </root>\n` +
    `    </mxGraphModel>\n` +
    `  </diagram>\n` +
    `</mxfile>\n`
  );
}
