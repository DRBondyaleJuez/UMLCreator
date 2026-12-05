import { describe, expect, it } from 'vitest';
import { exportName } from './ExportMenu.js';

describe('exportName', () => {
  it('names exports after the diagram file', () => {
    expect(exportName('docs/tienda.diagram.yaml', 'animated.svg')).toBe('tienda.animated.svg');
    expect(exportName('flujo.yml', 'svg')).toBe('flujo.svg');
    expect(exportName(null, 'svg')).toBe('diagram.svg');
  });
});
