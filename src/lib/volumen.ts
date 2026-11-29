import type { Producto } from '../types/wms';

/**
 * Obtiene el volumen unitario (m³) de un SKU según la Unidad de Medida (UM).
 * - Si UM es 'CAJA', prioriza huella_caja.m3 (con respaldo en huella_unidad.m3).
 * - Para otras UM (UND, PAQ, KG, LT), prioriza huella_unidad.m3 (con respaldo en huella_caja.m3).
 */
export function obtenerVolumenUnitario(producto: Producto | undefined, um: string): number {
  if (!producto) return 0;
  const umUpper = String(um || '').toUpperCase();
  const volCaja = Number(producto.huella_caja?.m3) || 0;
  const volUnidad = Number(producto.huella_unidad?.m3) || 0;

  if (umUpper === 'CAJA') {
    return volCaja > 0 ? volCaja : volUnidad;
  }
  return volUnidad > 0 ? volUnidad : volCaja;
}

/**
 * Calcula volumen total en m³: volumenUnitario × cantidad.
 */
export function calcularVolumenTotal(volumenUnitario: number, cantidad: number): number {
  const vu = Number(volumenUnitario) || 0;
  const cant = Number(cantidad) || 0;
  return Number((vu * cant).toFixed(4));
}

export function formatearVolumen(m3: number): string {
  const val = Number(m3) || 0;
  if (val === 0) return '0.0000';
  if (Math.abs(val) >= 1) return val.toFixed(3);
  return val.toFixed(4);
}
