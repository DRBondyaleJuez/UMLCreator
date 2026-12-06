/** Una persona que compra en la tienda. */
export class Cliente {
  private contraseña = '';
  pedidos: Pedido[] = [];
  direccion?: Direccion;
  constructor(
    public nombre: string,
    public email: string,
  ) {}
  hacerPedido(items: number): Pedido {
    return new Pedido(this, items);
  }
}

export interface Direccion {
  calle: string;
  ciudad: string;
}

export interface Facturable {
  total(): number;
}

export abstract class Entidad {
  id = 0;
  abstract descripcion(): string;
}

export class Pedido extends Entidad implements Facturable {
  estado: Estado = Estado.Pendiente;
  constructor(
    public cliente: Cliente,
    private cantidad: number,
  ) {
    super();
  }
  total(): number {
    return this.cantidad;
  }
  descripcion(): string {
    return `Pedido de ${this.cliente.nombre}`;
  }
}

export enum Estado {
  Pendiente,
  Enviado,
  Cancelado,
}

export type Cupon = { codigo: string; descuento: number; cliente?: Cliente };

class Interna {
  secreto = 1;
}

export const usaInterna = () => new Interna().secreto;
