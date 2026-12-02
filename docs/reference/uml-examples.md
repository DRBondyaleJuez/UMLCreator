# Reference examples (from _Introducción a UML_)

The course PDF _Introducción a UML_ (BIG school, Módulo 1: Ingeniería del Software) defines UML as
"a standard way of drawing how a system works" and shows five diagrams of one online shop
("Sistema Tienda Online"). They are the acceptance set for this project: **Diagram Studio must
reproduce all five**, from `.diagram.yaml` files, in the studio and the CLI.

Each diagram is transcribed below as Mermaid (the PDF's diagrams are drawn in Mermaid), followed by
what it requires from our format, layout and renderer. Labels stay in Spanish, so every part of the
pipeline must handle UTF-8 text (`¿`, `á`, `ñ`).

| #   | PDF slide          | Diagram type in our tool | Needed by roadmap task |
| --- | ------------------ | ------------------------ | ---------------------- |
| 1   | Casos de Uso       | `usecase`                | 5.1                    |
| 2   | Proceso            | `flowchart`              | 1.1 (first type)       |
| 3   | Secuencia          | `sequence`               | 5.2                    |
| 4   | Diagrama de Clases | `class`                  | 1.1 (first type)       |
| 5   | Componentes        | `component`              | 5.1                    |

## 1. Use case: Sistema Tienda Online

```mermaid
flowchart TB
  Cliente([Cliente])
  Administrador([Administrador])
  subgraph S[Sistema Tienda Online]
    UC1[Buscar producto]
    UC2[Añadir al carrito]
    UC3[Realizar pago]
    UC4[Ver historial]
    UC5[Gestionar productos]
    UC6[Ver estadísticas]
  end
  Cliente --> UC1 & UC2 & UC3 & UC4
  Administrador --> UC5 & UC6
```

Requires: `actor` elements outside a `system` boundary box; `usecase` elements inside it; actor-to-use-case
associations. Proper UML draws use cases as ellipses and actors as stick figures (the PDF uses rounded
boxes); our renderer should use the UML shapes. Add `include` / `extend` relations for completeness.

## 2. Process (flowchart): returns ("devolución")

```mermaid
flowchart LR
  A[Solicitar devolución] --> B{¿Dentro de 30 días?}
  B -- Sí --> C[Verificar estado producto]
  B -- No --> R[Rechazar solicitud]
  C --> D{¿Producto en buen estado?}
  D -- Sí --> E[Aprobar devolución]
  D -- No --> F[Solicitar fotos]
  F --> G{¿Fotos válidas?}
  G -- Sí --> E
  G -- No --> R
  E --> H[Procesar reembolso] --> I[Notificar cliente]
  R --> J[Enviar rechazo]
```

Requires: `process` and `decision` (diamond) shapes; labelled edges for decision branches (`Sí` / `No`);
left-to-right layered layout where two branches merge back into one node (`Aprobar devolución`,
`Rechazar solicitud`). Becomes `examples/flowchart-devolucion.diagram.yaml`.

## 3. Sequence: checkout

```mermaid
sequenceDiagram
  participant C as Cliente
  participant W as Web Frontend
  participant A as API Backend
  participant P as Servicio Pagos
  participant B as Banco
  participant D as Base de Datos
  C->>W: Confirmar compra
  W->>A: POST /checkout
  A->>D: Verificar stock
  D-->>A: Stock disponible
  A->>P: Solicitar pago
  P->>B: Autorizar tarjeta
  B-->>P: Pago aprobado
  P-->>A: Confirmación pago
  A->>D: Crear pedido
  A->>D: Reducir stock
  A-->>W: Pedido creado
  W-->>C: Confirmación pedido
```

Requires: participants as columns with lifelines (repeated at the bottom, as in the PDF); synchronous
calls (solid arrow) and replies (dashed arrow); messages in document order. A dedicated sequence layout,
not ELK. Good candidate for an `alt` fragment later (stock not available, payment declined).

## 4. Class: order domain

```mermaid
classDiagram
  class Cliente {
    +String id
    +String nombre
    +String email
    +String telefono
    +registrarse()
    +actualizarPerfil()
  }
  class Pedido {
    +String id
    +Date fecha
    +Double total
    +String estado
    +calcularTotal()
    +cambiarEstado()
  }
  class ItemPedido {
    +Integer cantidad
    +Double precioUnitario
    +calcularSubtotal()
  }
  class Producto {
    +String id
    +String nombre
    +Double precio
    +Integer stock
    +String categoria
    +actualizarStock()
    +aplicarDescuento()
  }
  Cliente "1" --> "0..*" Pedido : realiza
  Pedido "1" *-- "1..*" ItemPedido : contiene
  ItemPedido "1" --> "1" Producto : incluye
```

Requires: class boxes with name, attribute and method compartments, visibility markers (`+`);
`association` (with direction and label) and `composition` (filled diamond) relations; multiplicities on
both ends. Note the PDF's render clips class names ("Pedidc", "Producto" cut off): our renderer must size
boxes to their text. Becomes `examples/class-tienda-pedidos.diagram.yaml`, replacing the generic
"order service" example in the original roadmap.

## 5. Component: shop architecture

```mermaid
flowchart TB
  subgraph Frontend
    Web[Web App]
    Mobile[Mobile App]
  end
  subgraph Backend[Backend Services]
    GW[API Gateway]
    Pagos[Servicio Pagos]
    Auth[Servicio Autenticación]
    Pedidos[Servicio Pedidos]
    Productos[Servicio Productos]
  end
  subgraph Externos
    Banco[API Banco]
    Email[Servicio Email]
  end
  subgraph Datos
    DB[(Base de Datos)]
    Redis[(Cache Redis)]
  end
  Web --> GW
  Mobile --> GW
  GW --> Pagos & Auth & Pedidos & Productos
  GW --> Redis
  Pagos --> Banco
  Pedidos --> Email
  Auth --> DB
  Pedidos --> DB
  Productos --> DB
```

Requires: `component` elements, `database` (cylinder) shape, nested `group` containers (Frontend,
Backend Services, Externos, Datos), dependency arrows that cross group borders. ELK layered layout with
hierarchy (nested nodes).

## Tools compared in the PDF

| Tool       | Strength                | Weakness        | Best for          | What it means for us                                               |
| ---------- | ----------------------- | --------------- | ----------------- | ------------------------------------------------------------------ |
| Mermaid    | Plain text, versionable | Learning curve  | Technical teams   | Interop target: import/export Mermaid (roadmap 5.6)                |
| draw.io    | Visual interface        | Not versionable | Quick prototyping | Our studio gives the visual editing, our YAML gives the versioning |
| PlantUML   | Plain text, versionable | Learning curve  | Technical docs    | Checklist of UML shapes; import later (8.4)                        |
| Lucidchart | Collaborative           | Paid            | Large teams       | Optional real-time collaboration (8.5)                             |

Diagram Studio's pitch in the PDF's own terms: the visual interface of draw.io **and** the versionable
plain text of Mermaid/PlantUML, plus an agent interface none of them has.
