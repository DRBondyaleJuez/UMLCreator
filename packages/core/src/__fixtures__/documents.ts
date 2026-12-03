/**
 * Test fixtures: the PDF's returns process (flowchart) and order model (class diagram),
 * as plain objects. Each call returns a fresh copy, so tests can't affect each other.
 */
import type { ClassDocument, FlowchartDocument } from '../schema.js';

export function devolucionFlowchart(): FlowchartDocument {
  return {
    version: 1,
    id: 'devolucion-proceso',
    type: 'flowchart',
    title: 'Proceso de devolución',
    description: 'Cómo se decide si una devolución se aprueba o se rechaza.',
    elements: [
      { id: 'solicitar', kind: 'start', name: 'Solicitar devolución' },
      { id: 'dentro-plazo', kind: 'decision', name: '¿Dentro de 30 días?' },
      { id: 'verificar', kind: 'process', name: 'Verificar estado producto' },
      { id: 'buen-estado', kind: 'decision', name: '¿Producto en buen estado?' },
      { id: 'solicitar-fotos', kind: 'process', name: 'Solicitar fotos' },
      { id: 'fotos-validas', kind: 'decision', name: '¿Fotos válidas?' },
      { id: 'aprobar', kind: 'process', name: 'Aprobar devolución' },
      { id: 'reembolso', kind: 'process', name: 'Procesar reembolso' },
      { id: 'notificar', kind: 'end', name: 'Notificar cliente' },
      { id: 'rechazar', kind: 'process', name: 'Rechazar solicitud' },
      { id: 'enviar-rechazo', kind: 'end', name: 'Enviar rechazo' },
    ],
    relations: [
      { id: 'f1', kind: 'flow', from: 'solicitar', to: 'dentro-plazo' },
      { id: 'f2', kind: 'flow', from: 'dentro-plazo', to: 'verificar', label: 'Sí' },
      { id: 'f3', kind: 'flow', from: 'dentro-plazo', to: 'rechazar', label: 'No' },
      { id: 'f4', kind: 'flow', from: 'verificar', to: 'buen-estado' },
      { id: 'f5', kind: 'flow', from: 'buen-estado', to: 'aprobar', label: 'Sí' },
      { id: 'f6', kind: 'flow', from: 'buen-estado', to: 'solicitar-fotos', label: 'No' },
      { id: 'f7', kind: 'flow', from: 'solicitar-fotos', to: 'fotos-validas' },
      { id: 'f8', kind: 'flow', from: 'fotos-validas', to: 'aprobar', label: 'Sí' },
      { id: 'f9', kind: 'flow', from: 'fotos-validas', to: 'rechazar', label: 'No' },
      { id: 'f10', kind: 'flow', from: 'aprobar', to: 'reembolso' },
      { id: 'f11', kind: 'flow', from: 'reembolso', to: 'notificar' },
      { id: 'f12', kind: 'flow', from: 'rechazar', to: 'enviar-rechazo' },
    ],
    layout: { engine: 'elk-layered', direction: 'right' },
  };
}

export function tiendaClassDiagram(): ClassDocument {
  return {
    version: 1,
    id: 'tienda-pedidos-clases',
    type: 'class',
    title: 'Tienda online – modelo de pedidos',
    description: 'Cómo se relacionan clientes, pedidos, líneas de pedido y productos.',
    elements: [
      {
        id: 'cliente',
        kind: 'class',
        name: 'Cliente',
        attributes: ['+id: String', '+nombre: String', '+email: String', '+telefono: String'],
        methods: ['+registrarse()', '+actualizarPerfil()'],
      },
      {
        id: 'pedido',
        kind: 'class',
        name: 'Pedido',
        attributes: ['+id: String', '+fecha: Date', '+total: Double', '+estado: String'],
        methods: ['+calcularTotal()', '+cambiarEstado()'],
      },
      {
        id: 'item-pedido',
        kind: 'class',
        name: 'ItemPedido',
        attributes: ['+cantidad: Integer', '+precioUnitario: Double'],
        methods: ['+calcularSubtotal()'],
      },
      {
        id: 'producto',
        kind: 'class',
        name: 'Producto',
        attributes: [
          '+id: String',
          '+nombre: String',
          '+precio: Double',
          '+stock: Integer',
          '+categoria: String',
        ],
        methods: ['+actualizarStock()', '+aplicarDescuento()'],
      },
    ],
    relations: [
      {
        id: 'cliente-realiza-pedido',
        kind: 'association',
        from: 'cliente',
        to: 'pedido',
        label: 'realiza',
        multiplicity: { from: '1', to: '0..*' },
      },
      {
        id: 'pedido-contiene-items',
        kind: 'composition',
        from: 'pedido',
        to: 'item-pedido',
        label: 'contiene',
        multiplicity: { from: '1', to: '1..*' },
      },
      {
        id: 'item-incluye-producto',
        kind: 'association',
        from: 'item-pedido',
        to: 'producto',
        label: 'incluye',
        multiplicity: { from: '1', to: '1' },
      },
    ],
    style: { theme: 'default', legend: true },
    layout: { engine: 'elk-layered', direction: 'down', pinned: { producto: { x: 480, y: 120 } } },
    steps: [
      { show: ['cliente'], note: 'Todo empieza con un Cliente.' },
      { show: ['pedido', 'cliente-realiza-pedido'] },
      {
        show: ['item-pedido', 'producto', 'pedido-contiene-items', 'item-incluye-producto'],
        highlight: ['pedido-contiene-items'],
      },
    ],
  };
}
