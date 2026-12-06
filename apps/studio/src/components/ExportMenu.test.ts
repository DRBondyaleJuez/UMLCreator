import { describe, expect, it } from 'vitest';
import { exportName } from './ExportMenu.js';

describe('exportName', () => {
  it('names exports after the diagram file', () => {
    expect(exportName('docs/tienda.diagram.yaml', 'animated.svg')).toBe('tienda.animated.svg');
    expect(exportName('flujo.yml', 'diagram.svg')).toBe('flujo.diagram.svg');
    expect(exportName(null, 'html')).toBe('diagram.html');
  });
});
