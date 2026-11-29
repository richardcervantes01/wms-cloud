import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { calcularVolumenTotal, obtenerVolumenUnitario } from '../lib/volumen';
import type {
  Bodega,
  InventarioItem,
  KardexMovimiento,
  NivelUbicacion,
  OrdenInventario,
  Pedido,
  Producto,
  TipoBodega,
  Ubicacion,
  WmsDatabase,
} from '../types/wms';

const STORAGE_KEY = 'wms_corporativo_unificado_v3';

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export function formatearSegmento(v: string): string {
  const limpio = String(v || '').trim().toUpperCase();
  return /^\d+$/.test(limpio) ? pad2(parseInt(limpio, 10)) : limpio;
}

export function obtenerFechaHoy(): string {
  const h = new Date();
  return `${h.getFullYear()}-${pad2(h.getMonth() + 1)}-${pad2(h.getDate())}`;
}

export function obtenerFechaLegible(): string {
  const texto = new Date().toLocaleDateString('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function inferirNivelUbicacion(u: {
  tipo?: TipoBodega;
  altura?: string | null;
  nivel?: NivelUbicacion;
}): NivelUbicacion {
  if (u.nivel === 'BAJO' || u.nivel === 'ALTO') return u.nivel;
  if (u.tipo === 'PISO' || !u.altura) return 'BAJO';
  const num = parseInt(u.altura, 10);
  if (!Number.isNaN(num)) {
    return num <= 1 ? 'BAJO' : 'ALTO';
  }
  return u.altura.trim().toUpperCase() === 'A' ? 'BAJO' : 'ALTO';
}

export function compararUbicacionesPorNivel(
  a: Pick<Ubicacion, 'id' | 'nivel' | 'tipo' | 'altura'>,
  b: Pick<Ubicacion, 'id' | 'nivel' | 'tipo' | 'altura'>
): number {
  const nA = inferirNivelUbicacion(a) === 'BAJO' ? 0 : 1;
  const nB = inferirNivelUbicacion(b) === 'BAJO' ? 0 : 1;
  if (nA !== nB) return nA - nB;
  return a.id.localeCompare(b.id);
}

export function construirListaUbicaciones(
  bodegaCod: string,
  tipo: TipoBodega,
  eje1Total: number,
  eje2Total: number,
  alturaTotal: number,
  nivelesBajosHasta = 1,
  nivelPisoDefault: NivelUbicacion = 'BAJO'
): Ubicacion[] {
  const lista: Ubicacion[] = [];
  for (let i = 1; i <= eje1Total; i++) {
    for (let j = 1; j <= eje2Total; j++) {
      if (tipo === 'PISO') {
        const id = `${bodegaCod}-${pad2(i)}-${pad2(j)}`;
        lista.push({
          id,
          bodega: bodegaCod,
          tipo: 'PISO',
          eje1: pad2(i),
          eje2: pad2(j),
          altura: null,
          nivel: nivelPisoDefault,
          bloqueada: false,
          movimientos: 0,
        });
      } else {
        for (let k = 1; k <= alturaTotal; k++) {
          const id = `${bodegaCod}-${pad2(i)}-${pad2(j)}-${pad2(k)}`;
          lista.push({
            id,
            bodega: bodegaCod,
            tipo: 'RACKS',
            eje1: pad2(i),
            eje2: pad2(j),
            altura: pad2(k),
            nivel: k <= nivelesBajosHasta ? 'BAJO' : 'ALTO',
            bloqueada: false,
            movimientos: 0,
          });
        }
      }
    }
  }
  return lista;
}

function hidratarVolumenes(db: WmsDatabase): WmsDatabase {
  const prodPorCodigo = new Map<string, Producto>();
  db.productos.forEach((p) => prodPorCodigo.set(p.codigo, p));

  const inventario: InventarioItem[] = db.inventario.map((inv) => {
    const prod = prodPorCodigo.get(inv.codigo);
    const vu =
      typeof inv.volumen_unitario === 'number' && inv.volumen_unitario > 0
        ? inv.volumen_unitario
        : obtenerVolumenUnitario(prod, inv.um);
    return {
      ...inv,
      volumen_unitario: vu,
      volumen_total: calcularVolumenTotal(vu, inv.cantidad),
    };
  });

  const kardex: KardexMovimiento[] = db.kardex.map((k) => {
    const prod = prodPorCodigo.get(k.codigo);
    const vu =
      typeof k.volumen_unitario === 'number' && k.volumen_unitario > 0
        ? k.volumen_unitario
        : obtenerVolumenUnitario(prod, k.um);
    return {
      ...k,
      volumen_unitario: vu,
      volumen_total: calcularVolumenTotal(vu, k.cantidad),
    };
  });

  const pedidos: Pedido[] = db.pedidos.map((ped) => ({
    ...ped,
    items: ped.items.map((it) => {
      const prod = prodPorCodigo.get(it.codigo);
      const vu =
        typeof it.volumen_unitario === 'number' && it.volumen_unitario > 0
          ? it.volumen_unitario
          : obtenerVolumenUnitario(prod, it.um);
      return {
        ...it,
        volumen_unitario: vu,
        volumen_total: calcularVolumenTotal(vu, it.cantidad),
      };
    }),
  }));

  const ubicaciones: Ubicacion[] = (db.ubicaciones ?? []).map((u) => ({
    ...u,
    nivel: inferirNivelUbicacion(u),
    bloqueada: Boolean(u.bloqueada),
  }));

  const ordenesInventario: OrdenInventario[] = (db.ordenesInventario ?? []).map((ord) => ({
    ...ord,
    nivel_filtro:
      ord.nivel_filtro === 'BAJO' || ord.nivel_filtro === 'ALTO' || ord.nivel_filtro === 'TODOS'
        ? ord.nivel_filtro
        : 'TODOS',
    criterios: Array.isArray(ord.criterios) ? ord.criterios : [],
    items: (ord.items ?? []).map((it) => {
      const prod = prodPorCodigo.get(it.codigo);
      const vu =
        typeof it.volumen_unitario === 'number' && it.volumen_unitario > 0
          ? it.volumen_unitario
          : obtenerVolumenUnitario(prod, it.um);
      const volSis = calcularVolumenTotal(vu, it.stock_sistema);
      const volCont =
        it.stock_contado !== null && it.stock_contado !== undefined
          ? calcularVolumenTotal(vu, it.stock_contado)
          : null;
      return {
        ...it,
        volumen_unitario: vu,
        volumen_sistema: volSis,
        volumen_contado: volCont,
      };
    }),
  }));

  return {
    ...db,
    correlativoTraslado: db.correlativoTraslado || 1,
    correlativoInventario: db.correlativoInventario || 1,
    ubicaciones,
    inventario,
    kardex,
    pedidos,
    ordenesInventario,
  };
}

export function crearDatosIniciales(): WmsDatabase {
  const hoy = obtenerFechaHoy();
  const ubisB01 = construirListaUbicaciones('B01', 'RACKS', 2, 4, 3);
  const ubisB02 = construirListaUbicaciones('B02', 'PISO', 2, 4, 1);

  const marcarMovs = (lista: Ubicacion[], mapa: Record<string, number>) =>
    lista.map((u) => (mapa[u.id] ? { ...u, movimientos: mapa[u.id] } : u));

  const ubicaciones = [
    ...marcarMovs(ubisB01, {
      'B01-01-01-01': 5,
      'B01-01-02-01': 3,
      'B01-01-03-02': 2,
      'B01-02-01-01': 4,
      'B01-02-02-02': 1,
    }),
    ...marcarMovs(ubisB02, {
      'B02-01-01': 4,
      'B02-01-02': 2,
      'B02-02-01': 1,
    }),
  ];

  const base: WmsDatabase = {
    correlativoRecepcion: 4,
    correlativoPedido: 2,
    correlativoDespacho: 1,
    correlativoTraslado: 1,
    correlativoInventario: 1,
    usuarios: [],
    almacenes: [
      { id: 'est-1', codigo: 'DISP', nombre: 'Disponible', permite_despacho: true },
      { id: 'est-2', codigo: 'CUAR', nombre: 'Cuarentena', permite_despacho: false },
      { id: 'est-3', codigo: 'DANA', nombre: 'Dañado', permite_despacho: false },
    ],
    bodegas: [
      { codigo: 'B01', nombre: 'Almacén Racks Principal', tipo: 'RACKS', eje1: 2, eje2: 4, altura: 3 },
      { codigo: 'B02', nombre: 'Zona Piso Alta Rotación', tipo: 'PISO', eje1: 2, eje2: 4, altura: 0 },
    ],
    ubicaciones,
    clientes: [
      { id: 'cli-1', ruc: '20554433221', nombre: 'Distribuidora Central SAC' },
      { id: 'cli-2', ruc: '20601984310', nombre: 'Comercial Andina Mayorista' },
      { id: 'cli-3', ruc: '20512874902', nombre: 'Importaciones Pacífico Sur' },
    ],
    transportes: [
      { id: 'tra-1', placa: 'ABC-123', tipo: 'Furgón 5TN' },
      { id: 'tra-2', placa: 'F4K-892', tipo: 'Camión Plataforma 12TN' },
      { id: 'tra-3', placa: 'D8M-410', tipo: 'Panel Urbano 2TN' },
    ],
    productos: [
      {
        id: 'p1',
        codigo: 'SKU-001',
        cod_adic: 'AD-100',
        descripcion: 'Agua Mineral Sin Gas 625ml',
        um: 'CAJA',
        barra: '7750123456789',
        familia: 'Bebidas',
        huella_unidad: { alto: 22, ancho: 6.5, largo: 6.5, peso: 0.65, m3: 0.00093 },
        huella_caja: { alto: 24, ancho: 28, largo: 21, peso: 8.1, m3: 0.014112, und: 12 },
      },
      {
        id: 'p2',
        codigo: 'SKU-002',
        cod_adic: 'AD-205',
        descripcion: 'Aceite Vegetal Refinado 1L',
        um: 'CAJA',
        barra: '7750987654321',
        familia: 'Abarrotes',
        huella_unidad: { alto: 28, ancho: 8, largo: 8, peso: 0.94, m3: 0.001792 },
        huella_caja: { alto: 30, ancho: 34, largo: 26, peso: 11.8, m3: 0.02652, und: 12 },
      },
      {
        id: 'p3',
        codigo: 'SKU-003',
        cod_adic: 'AD-310',
        descripcion: 'Detergente Industrial 5kg',
        um: 'UND',
        barra: '7750456789123',
        familia: 'Limpieza',
        huella_unidad: { alto: 32, ancho: 22, largo: 16, peso: 5.1, m3: 0.011264 },
        huella_caja: { alto: 34, ancho: 46, largo: 34, peso: 21.0, m3: 0.053176, und: 4 },
      },
      {
        id: 'p4',
        codigo: 'SKU-004',
        cod_adic: 'AD-418',
        descripcion: 'Conserva de Atún Filete 170g',
        um: 'CAJA',
        barra: '7750741852963',
        familia: 'Conservas',
        huella_unidad: { alto: 4.5, ancho: 8.5, largo: 8.5, peso: 0.21, m3: 0.000325 },
        huella_caja: { alto: 19, ancho: 36, largo: 27, peso: 10.6, m3: 0.018468, und: 48 },
      },
    ],
    inventario: [
      {
        id: 'inv-1',
        ubicacion_id: 'B01-01-01-01',
        cliente_id: 'cli-1',
        cliente_nombre: 'Distribuidora Central SAC',
        codigo: 'SKU-001',
        cod_adic: 'AD-100',
        descripcion: 'Agua Mineral Sin Gas 625ml',
        um: 'CAJA',
        almacen_estado: 'Disponible',
        cantidad: 180,
        volumen_unitario: 0.014112,
        volumen_total: 2.5402,
      },
      {
        id: 'inv-2',
        ubicacion_id: 'B01-01-02-01',
        cliente_id: 'cli-1',
        cliente_nombre: 'Distribuidora Central SAC',
        codigo: 'SKU-002',
        cod_adic: 'AD-205',
        descripcion: 'Aceite Vegetal Refinado 1L',
        um: 'CAJA',
        almacen_estado: 'Disponible',
        cantidad: 95,
        volumen_unitario: 0.02652,
        volumen_total: 2.5194,
      },
      {
        id: 'inv-3',
        ubicacion_id: 'B01-02-01-01',
        cliente_id: 'cli-2',
        cliente_nombre: 'Comercial Andina Mayorista',
        codigo: 'SKU-004',
        cod_adic: 'AD-418',
        descripcion: 'Conserva de Atún Filete 170g',
        um: 'CAJA',
        almacen_estado: 'Disponible',
        cantidad: 140,
        volumen_unitario: 0.018468,
        volumen_total: 2.5855,
      },
      {
        id: 'inv-4',
        ubicacion_id: 'B01-01-03-02',
        cliente_id: 'cli-3',
        cliente_nombre: 'Importaciones Pacífico Sur',
        codigo: 'SKU-003',
        cod_adic: 'AD-310',
        descripcion: 'Detergente Industrial 5kg',
        um: 'UND',
        almacen_estado: 'Cuarentena',
        cantidad: 32,
        volumen_unitario: 0.011264,
        volumen_total: 0.3604,
      },
      {
        id: 'inv-5',
        ubicacion_id: 'B02-01-01',
        cliente_id: 'cli-2',
        cliente_nombre: 'Comercial Andina Mayorista',
        codigo: 'SKU-001',
        cod_adic: 'AD-100',
        descripcion: 'Agua Mineral Sin Gas 625ml',
        um: 'CAJA',
        almacen_estado: 'Disponible',
        cantidad: 220,
        volumen_unitario: 0.014112,
        volumen_total: 3.1046,
      },
      {
        id: 'inv-6',
        ubicacion_id: 'B02-01-02',
        cliente_id: 'cli-3',
        cliente_nombre: 'Importaciones Pacífico Sur',
        codigo: 'SKU-002',
        cod_adic: 'AD-205',
        descripcion: 'Aceite Vegetal Refinado 1L',
        um: 'CAJA',
        almacen_estado: 'Disponible',
        cantidad: 64,
        volumen_unitario: 0.02652,
        volumen_total: 1.6973,
      },
    ],
    kardex: [
      {
        id: 'k-1',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000001',
        guia: 'T001-0004521',
        cliente_id: 'cli-1',
        cliente_nombre: 'Distribuidora Central SAC',
        transporte: 'ABC-123 (Furgón 5TN)',
        ubicacion_id: 'B01-01-01-01',
        codigo: 'SKU-001',
        cod_adic: 'AD-100',
        descripcion: 'Agua Mineral Sin Gas 625ml',
        um: 'CAJA',
        almacen: 'Disponible',
        cantidad: 180,
        volumen_unitario: 0.014112,
        volumen_total: 2.5402,
        observaciones: 'Ingreso conforme, precinto verificado',
      },
      {
        id: 'k-2',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000001',
        guia: 'T001-0004521',
        cliente_id: 'cli-1',
        cliente_nombre: 'Distribuidora Central SAC',
        transporte: 'ABC-123 (Furgón 5TN)',
        ubicacion_id: 'B01-01-02-01',
        codigo: 'SKU-002',
        cod_adic: 'AD-205',
        descripcion: 'Aceite Vegetal Refinado 1L',
        um: 'CAJA',
        almacen: 'Disponible',
        cantidad: 95,
        volumen_unitario: 0.02652,
        volumen_total: 2.5194,
        observaciones: 'Ingreso conforme, precinto verificado',
      },
      {
        id: 'k-3',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000002',
        guia: 'T002-0001189',
        cliente_id: 'cli-2',
        cliente_nombre: 'Comercial Andina Mayorista',
        transporte: 'F4K-892 (Camión Plataforma 12TN)',
        ubicacion_id: 'B02-01-01',
        codigo: 'SKU-001',
        cod_adic: 'AD-100',
        descripcion: 'Agua Mineral Sin Gas 625ml',
        um: 'CAJA',
        almacen: 'Disponible',
        cantidad: 220,
        volumen_unitario: 0.014112,
        volumen_total: 3.1046,
        observaciones: 'Paletizado en zona piso',
      },
      {
        id: 'k-4',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000002',
        guia: 'T002-0001189',
        cliente_id: 'cli-2',
        cliente_nombre: 'Comercial Andina Mayorista',
        transporte: 'F4K-892 (Camión Plataforma 12TN)',
        ubicacion_id: 'B01-02-01-01',
        codigo: 'SKU-004',
        cod_adic: 'AD-418',
        descripcion: 'Conserva de Atún Filete 170g',
        um: 'CAJA',
        almacen: 'Disponible',
        cantidad: 140,
        volumen_unitario: 0.018468,
        volumen_total: 2.5855,
        observaciones: 'Estiba en rack nivel 1',
      },
      {
        id: 'k-5',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000003',
        guia: 'T004-0000832',
        cliente_id: 'cli-3',
        cliente_nombre: 'Importaciones Pacífico Sur',
        transporte: 'D8M-410 (Panel Urbano 2TN)',
        ubicacion_id: 'B01-01-03-02',
        codigo: 'SKU-003',
        cod_adic: 'AD-310',
        descripcion: 'Detergente Industrial 5kg',
        um: 'UND',
        almacen: 'Cuarentena',
        cantidad: 32,
        volumen_unitario: 0.011264,
        volumen_total: 0.3604,
        observaciones: 'Pendiente revisión de lote calidad',
      },
      {
        id: 'k-6',
        fecha: hoy,
        tipo_movimiento: 'INGRESO',
        orden: 'REC-000003',
        guia: 'T004-0000832',
        cliente_id: 'cli-3',
        cliente_nombre: 'Importaciones Pacífico Sur',
        transporte: 'D8M-410 (Panel Urbano 2TN)',
        ubicacion_id: 'B02-01-02',
        codigo: 'SKU-002',
        cod_adic: 'AD-205',
        descripcion: 'Aceite Vegetal Refinado 1L',
        um: 'CAJA',
        almacen: 'Disponible',
        cantidad: 64,
        volumen_unitario: 0.02652,
        volumen_total: 1.6973,
        observaciones: 'Aprobado para despacho',
      },
    ],
    pedidos: [
      {
        id: 'ped-1',
        orden: 'PED-000001',
        fecha: hoy,
        cliente_id: 'cli-1',
        cliente_nombre: 'Distribuidora Central SAC',
        estado: 'PENDIENTE',
        observaciones: 'Preparar para salida turno tarde',
        items: [
          {
            id: 'pi-1',
            ubicacion_id: 'B01-01-01-01',
            codigo: 'SKU-001',
            cod_adic: 'AD-100',
            descripcion: 'Agua Mineral Sin Gas 625ml',
            um: 'CAJA',
            almacen_estado: 'Disponible',
            cantidad: 40,
            volumen_unitario: 0.014112,
            volumen_total: 0.5645,
          },
          {
            id: 'pi-2',
            ubicacion_id: 'B01-01-02-01',
            codigo: 'SKU-002',
            cod_adic: 'AD-205',
            descripcion: 'Aceite Vegetal Refinado 1L',
            um: 'CAJA',
            almacen_estado: 'Disponible',
            cantidad: 20,
            volumen_unitario: 0.02652,
            volumen_total: 0.5304,
          },
        ],
      },
    ],
    ordenesInventario: [],
  };

  return hidratarVolumenes(base);
}

export function cargarLocalDB(): WmsDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const inicial = crearDatosIniciales();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(inicial));
      return inicial;
    }
    const parsed = JSON.parse(raw) as Partial<WmsDatabase>;
    const base = crearDatosIniciales();
    return hidratarVolumenes({
      ...base,
      ...parsed,
      correlativoTraslado: parsed.correlativoTraslado ?? 1,
      correlativoInventario: parsed.correlativoInventario ?? 1,
      usuarios: Array.isArray(parsed.usuarios) ? parsed.usuarios : [],
      almacenes: Array.isArray(parsed.almacenes) ? parsed.almacenes : base.almacenes,
      bodegas: Array.isArray(parsed.bodegas) ? parsed.bodegas : base.bodegas,
      ubicaciones: Array.isArray(parsed.ubicaciones) ? parsed.ubicaciones : base.ubicaciones,
      inventario: Array.isArray(parsed.inventario) ? parsed.inventario : base.inventario,
      clientes: Array.isArray(parsed.clientes) ? parsed.clientes : base.clientes,
      transportes: Array.isArray(parsed.transportes) ? parsed.transportes : base.transportes,
      productos: Array.isArray(parsed.productos) ? parsed.productos : base.productos,
      kardex: Array.isArray(parsed.kardex) ? parsed.kardex : base.kardex,
      pedidos: Array.isArray(parsed.pedidos) ? parsed.pedidos : base.pedidos,
      ordenesInventario: Array.isArray(parsed.ordenesInventario) ? parsed.ordenesInventario : [],
    });
  } catch {
    return crearDatosIniciales();
  }
}

export function guardarLocalDB(db: WmsDatabase): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export async function cargarDesdeSupabase(): Promise<WmsDatabase | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const [
    profilesRes,
    almacenesRes,
    bodegasRes,
    ubicacionesRes,
    clientesRes,
    transportesRes,
    productosRes,
    inventarioRes,
    kardexRes,
    pedidosRes,
    pedidoItemsRes,
    ordenesInvRes,
    ordenInvItemsRes,
  ] = await Promise.all([
    supabase.from('profiles').select('id, nombre, usuario, rol, activo'),
    supabase.from('almacenes_estados').select('id, codigo, nombre, permite_despacho'),
    supabase.from('bodegas').select('codigo, nombre, tipo, eje1, eje2, altura'),
    supabase
      .from('ubicaciones')
      .select('id, bodega, tipo, eje1, eje2, altura, nivel, bloqueada, movimientos')
      .order('id'),
    supabase.from('clientes').select('id, ruc, nombre').order('nombre'),
    supabase.from('transportes').select('id, placa, tipo').order('placa'),
    supabase.from('productos').select('*').order('codigo'),
    supabase.from('inventario').select('*'),
    supabase.from('kardex').select('*').order('created_at', { ascending: false }).limit(500),
    supabase.from('pedidos').select('*').order('created_at', { ascending: false }),
    supabase.from('pedido_items').select('*'),
    supabase.from('ordenes_inventario').select('*').order('created_at', { ascending: false }),
    supabase.from('orden_inventario_items').select('*'),
  ]);

  if (bodegasRes.error) {
    throw new Error(`No se pudo consultar Supabase: ${bodegasRes.error.message}`);
  }

  const itemsPorPedido = new Map<string, typeof pedidoItemsRes.data>();
  (pedidoItemsRes.data ?? []).forEach((it) => {
    const arr = itemsPorPedido.get(it.pedido_id) ?? [];
    arr.push(it);
    itemsPorPedido.set(it.pedido_id, arr);
  });

  const itemsPorOrdenInv = new Map<string, typeof ordenInvItemsRes.data>();
  (ordenInvItemsRes.data ?? []).forEach((it) => {
    const arr = itemsPorOrdenInv.get(it.orden_inventario_id) ?? [];
    arr.push(it);
    itemsPorOrdenInv.set(it.orden_inventario_id, arr);
  });

  const kardex = (kardexRes.data ?? []).map((k) => ({
    ...k,
    cantidad: Number(k.cantidad),
    volumen_unitario: Number(k.volumen_unitario ?? 0),
    volumen_total: Number(k.volumen_total ?? 0),
  }));

  const pedidos = (pedidosRes.data ?? []).map((p) => ({
    ...p,
    items: (itemsPorPedido.get(p.id) ?? []).map((it) => ({
      ...it,
      cantidad: Number(it.cantidad),
      volumen_unitario: Number(it.volumen_unitario ?? 0),
      volumen_total: Number(it.volumen_total ?? 0),
    })),
  }));

  const ordenesInventario: OrdenInventario[] = (ordenesInvRes.data ?? []).map((o) => ({
    ...o,
    criterios: Array.isArray(o.criterios) ? o.criterios : [],
    items: (itemsPorOrdenInv.get(o.id) ?? []).map((it) => ({
      ...it,
      stock_sistema: Number(it.stock_sistema ?? 0),
      stock_contado: it.stock_contado !== null && it.stock_contado !== undefined ? Number(it.stock_contado) : null,
      diferencia: it.diferencia !== null && it.diferencia !== undefined ? Number(it.diferencia) : null,
      volumen_unitario: Number(it.volumen_unitario ?? 0),
      volumen_sistema: Number(it.volumen_sistema ?? 0),
      volumen_contado:
        it.volumen_contado !== null && it.volumen_contado !== undefined ? Number(it.volumen_contado) : null,
    })),
  }));

  const maxRec = kardex
    .filter((k) => k.orden.startsWith('REC-'))
    .reduce((m, k) => Math.max(m, parseInt(k.orden.replace('REC-', ''), 10) || 0), 0);
  const maxPed = pedidos.reduce(
    (m, p) => Math.max(m, parseInt(String(p.orden).replace('PED-', ''), 10) || 0),
    0
  );
  const maxDes = kardex
    .filter((k) => k.orden.startsWith('DES-'))
    .reduce((m, k) => Math.max(m, parseInt(k.orden.replace('DES-', ''), 10) || 0), 0);
  const maxTra = kardex
    .filter((k) => k.orden.startsWith('TRA-'))
    .reduce((m, k) => Math.max(m, parseInt(k.orden.replace('TRA-', ''), 10) || 0), 0);
  const maxInv = ordenesInventario.reduce(
    (m, o) => Math.max(m, parseInt(String(o.codigo).replace('INV-', ''), 10) || 0),
    0
  );

  return hidratarVolumenes({
    correlativoRecepcion: maxRec + 1,
    correlativoPedido: maxPed + 1,
    correlativoDespacho: maxDes + 1,
    correlativoTraslado: maxTra + 1,
    correlativoInventario: maxInv + 1,
    usuarios: profilesRes.data ?? [],
    almacenes: almacenesRes.data ?? [],
    bodegas: (bodegasRes.data ?? []) as Bodega[],
    ubicaciones: ubicacionesRes.data ?? [],
    clientes: clientesRes.data ?? [],
    transportes: transportesRes.data ?? [],
    productos: productosRes.data ?? [],
    inventario: (inventarioRes.data ?? []).map((i) => ({
      ...i,
      cantidad: Number(i.cantidad),
      volumen_unitario: Number(i.volumen_unitario ?? 0),
      volumen_total: Number(i.volumen_total ?? 0),
    })),
    kardex,
    pedidos,
    ordenesInventario,
  });
}
