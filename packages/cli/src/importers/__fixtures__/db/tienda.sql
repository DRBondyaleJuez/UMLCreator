-- Tienda online
CREATE TABLE categorias (
  id INTEGER PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL -- nombre, con acentos: camión
);

CREATE TABLE "public"."clientes" (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE
);

CREATE TABLE productos (
  id INTEGER PRIMARY KEY,
  categoria_id INTEGER REFERENCES categorias(id),
  nombre TEXT NOT NULL,
  precio NUMERIC(10, 2) NOT NULL
);

CREATE TABLE pedidos (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL,
  fecha DATE,
  CONSTRAINT fk_cliente FOREIGN KEY (cliente_id) REFERENCES clientes (id)
);

CREATE TABLE items_pedido (
  pedido_id INTEGER NOT NULL,
  producto_id INTEGER NOT NULL,
  cantidad INTEGER NOT NULL,
  PRIMARY KEY (pedido_id, producto_id),
  FOREIGN KEY (pedido_id) REFERENCES pedidos(id)
);

ALTER TABLE items_pedido ADD CONSTRAINT fk_producto FOREIGN KEY (producto_id) REFERENCES productos(id);
