/** Name, version and up-front instructions, shared by the local and the remote server. */
export const SERVER_NAME = 'diagram-studio';
export const SERVER_VERSION = '0.3.0';

/** What every Diagram Studio server tells the model up front. */
export function instructions({ canRender }: { canRender: boolean }): string {
  return (
    'Diagram Studio keeps diagrams as *.diagram.yaml files. Never write the YAML yourself: ' +
    'create a file with create_diagram, change it with apply_ops (small JSON operations, all ' +
    'or nothing), then ' +
    (canRender
      ? 'render_png and look at the image before telling the user it is done.'
      : 'validate it, and use show_diagram to show the user the result.')
  );
}
