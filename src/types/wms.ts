export type RolUsuario = 'Administrador' | 'Supervisor' | 'Operador';
export type TipoBodega = 'RACKS' | 'PISO';
export type NivelUbicacion = 'BAJO' | 'ALTO';
export type FiltroNivelInventario = 'BAJO' | 'ALTO' | 'TODOS';
export type UnidadMedida = 'UND' | 'CAJA' | 'PAQ' | 'KG' | 'LT';
export type TipoMovimiento = 'INGRESO' | 'SALIDA' | 'TRASLADO';
export type EstadoPedido = 'PENDIENTE' | 'DESPACHADO' | 'ANULADO';
export type TipoInventario = 'UBICACIONES' | 'SKU';
export type EstadoInventario = 'ASIGNADO' | 'EN_PROCESO' | 'COMPLETADO' | 'ANULADO';

export type ModuloActivo =
  | 'dashboard'
  | 'recepcion'
  | 'pedidos'
  | 'despacho'
  | 'traslados'
  | 'inventarios'
  | 'ubicaciones'
  | 'mapa'
  | 'kardex'
  | 'configuracion';

export type SubtabConfig =
  | 'productos'
  | 'ubicaciones'
  | 'almacen'
  | 'clientes'
  | 'transportes'
  | 'usuarios';

export interface UsuarioWMS {
  id: string;
  nombre: string;
  usuario: string;
  email?: string;
  passwordHash?: string;
  salt?: string;
  rol: RolUsuario;
  activo: boolean;
}

export interface SesionUsuario {
  id: string;
  usuario: string;
  nombre: string;
  rol: RolUsuario;
  modo: 'firebase' | 'supabase' | 'local';
}

export interface AlmacenEstado {
  id: string;
  codigo: string;
  nombre: string;
  permite_despacho: boolean;
}

export interface Bodega {
  codigo: string;
  nombre: string;
  tipo: TipoBodega;
  eje1: number;
  eje2: number;
  altura: number;
}

export interface Ubicacion {
  id: string;
  bodega: string;
  tipo: TipoBodega;
  eje1: string;
  eje2: string;
  altura: string | null;
  nivel: NivelUbicacion;
  bloqueada: boolean;
  movimientos: number;
}

export interface Cliente {
  id: string;
  ruc: string;
  nombre: string;
}

export interface Transporte {
  id: string;
  placa: string;
  tipo: string;
}

export interface HuellaUnidad {
  alto: number;
  ancho: number;
  largo: number;
  peso: number;
  m3: number;
}

export interface HuellaCaja extends HuellaUnidad {
  und: number;
}

export interface Producto {
  id: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: UnidadMedida;
  barra: string;
  familia: string;
  huella_unidad: HuellaUnidad;
  huella_caja: HuellaCaja;
}

export interface InventarioItem {
  id: string;
  ubicacion_id: string;
  cliente_id: string;
  cliente_nombre: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  almacen_estado: string;
  cantidad: number;
  volumen_unitario: number;
  volumen_total: number;
}

export interface KardexMovimiento {
  id: string;
  fecha: string;
  tipo_movimiento: TipoMovimiento;
  orden: string;
  guia: string;
  cliente_id: string;
  cliente_nombre: string;
  transporte: string;
  ubicacion_id: string;
  ubicacion_origen?: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  almacen: string;
  cantidad: number;
  volumen_unitario: number;
  volumen_total: number;
  observaciones: string;
}

export interface PedidoLinea {
  id: string;
  ubicacion_id: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  almacen_estado: string;
  cantidad: number;
  volumen_unitario: number;
  volumen_total: number;
}

export interface Pedido {
  id: string;
  orden: string;
  fecha: string;
  cliente_id: string;
  cliente_nombre: string;
  estado: EstadoPedido;
  observaciones: string;
  items: PedidoLinea[];
  guia_despacho?: string;
  transporte_despacho?: string;
  fecha_despacho?: string;
  orden_despacho?: string;
}

export interface TareaInventarioLinea {
  id: string;
  ubicacion_id: string;
  cliente_id: string;
  cliente_nombre: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  almacen_estado: string;
  stock_sistema: number;
  stock_contado: number | null;
  diferencia: number | null;
  volumen_unitario: number;
  volumen_sistema: number;
  volumen_contado: number | null;
  observacion?: string;
}

export interface OrdenInventario {
  id: string;
  codigo: string;
  fecha: string;
  tipo: TipoInventario;
  nivel_filtro: FiltroNivelInventario;
  criterios: string[];
  operario_id: string;
  operario_nombre: string;
  asignado_por: string;
  asignado_rol: RolUsuario;
  estado: EstadoInventario;
  ajuste_aplicado?: boolean;
  observaciones: string;
  items: TareaInventarioLinea[];
  fecha_completado?: string;
}

export interface WmsDatabase {
  correlativoRecepcion: number;
  correlativoPedido: number;
  correlativoDespacho: number;
  correlativoTraslado: number;
  correlativoInventario: number;
  usuarios: UsuarioWMS[];
  almacenes: AlmacenEstado[];
  bodegas: Bodega[];
  ubicaciones: Ubicacion[];
  inventario: InventarioItem[];
  clientes: Cliente[];
  transportes: Transporte[];
  productos: Producto[];
  kardex: KardexMovimiento[];
  pedidos: Pedido[];
  ordenesInventario: OrdenInventario[];
}

export interface ToastMessage {
  id: string;
  mensaje: string;
  tipo: 'success' | 'error' | 'info';
}
