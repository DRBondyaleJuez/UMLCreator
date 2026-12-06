import { calcular } from '@tienda/nucleo';
import { formatear } from '@tienda/utiles/fechas';

export const total = () => formatear(calcular());
