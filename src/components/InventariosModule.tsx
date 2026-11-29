import { useMemo, useState } from 'react';
import {
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Layers,
  MapPin,
  Save,
  Search,
  XCircle,
} from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { calcularVolumenTotal, formatearVolumen, obtenerVolumenUnitario } from '../lib/volumen';
import {
  compararUbicacionesPorNivel,
  inferirNivelUbicacion,
  obtenerFechaHoy,
} from '../services/wmsStore';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type {
  FiltroNivelInventario,
  OrdenInventario,
  SesionUsuario,
  TareaInventarioLinea,
  TipoInventario,
  WmsDatabase,
} from '../types/wms';

export interface NuevaOrdenInventarioPayload {
  fecha: string;
  tipo: TipoInventario;
  nivelFiltro: FiltroNivelInventario;
  criterios: string[];
  operarioId: string;
  operarioNombre: string;
  observaciones: string;
  items: TareaInventarioLinea[];
}

interface InventariosModuleProps {
  db: WmsDatabase;
  sesion: SesionUsuario;
  onCrearOrdenInventario: (payload: NuevaOrdenInventarioPayload) => void;
  onActualizarConteo: (ordenId: string, items: TareaInventarioLinea[], finalizar: boolean) => void;
  onAnularOrdenInventario: (ordenId: string) => void;
  onAplicarAjusteInventario: (ordenId: string) => void;
  onIrAUsuarios: () => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

function etiquetaNivelFiltro(n: FiltroNivelInventario): string {
  if (n === 'BAJO') return 'Nivel Bajo';
  if (n === 'ALTO') return 'Nivel Alto';
  return 'Todos los Niveles';
}

export function InventariosModule({
  db,
  sesion,
  onCrearOrdenInventario,
  onActualizarConteo,
  onAnularOrdenInventario,
  onAplicarAjusteInventario,
  onIrAUsuarios,
  onNotify,
}: InventariosModuleProps) {
  const hoy = obtenerFechaHoy();
  const proximoCodigo = `INV-${String(db.correlativoInventario).padStart(6, '0')}`;
  const puedeDesignar = sesion.rol === 'Administrador' || sesion.rol === 'Supervisor';

  // Paso 1 obligatorio: Nivel Bajo o Nivel Alto (por defecto BAJO)
  const [nivelFiltro, setNivelFiltro] = useState<FiltroNivelInventario>('BAJO');
  const [tipo, setTipo] = useState<TipoInventario>('UBICACIONES');
  const [fecha, setFecha] = useState(hoy);
  const [observaciones, setObservaciones] = useState('');
  const [operarioId, setOperarioId] = useState('');
  const [bodegaFiltro, setBodegaFiltro] = useState('TODAS');
  const [soloConStock, setSoloConStock] = useState(false);
  const [busquedaSku, setBusquedaSku] = useState('');
  const [ubicacionesElegidas, setUbicacionesElegidas] = useState<string[]>([]);
  const [skusElegidos, setSkusElegidos] = useState<string[]>([]);

  // Seguimiento y mesa de conteo
  const [filtroEstado, setFiltroEstado] = useState<string>('TODOS');
  const [ordenActivaId, setOrdenActivaId] = useState<string | null>(null);
  const [borradorConteo, setBorradorConteo] = useState<
    Record<string, { cant: string; obs: string }>
  >({});
  const [ordenAAnular, setOrdenAAnular] = useState<string | null>(null);
  const [ordenAAjustar, setOrdenAAjustar] = useState<string | null>(null);

  const ubicacionPorId = useMemo(
    () => new Map(db.ubicaciones.map((u) => [u.id, u])),
    [db.ubicaciones]
  );

  // Conteos rápidos por nivel (solo ubicaciones activas desbloqueadas)
  const conteoPorNivel = useMemo(() => {
    let bajo = 0;
    let alto = 0;
    let bloqueadas = 0;
    db.ubicaciones.forEach((u) => {
      if (u.bloqueada) {
        bloqueadas++;
        return;
      }
      if (inferirNivelUbicacion(u) === 'BAJO') bajo++;
      else alto++;
    });
    return { bajo, alto, todos: bajo + alto, bloqueadas };
  }, [db.ubicaciones]);

  // Ubicaciones elegibles según nivelFiltro (excluye bloqueadas, ordena BAJO -> ALTO)
  const ubicacionesElegibles = useMemo(() => {
    return db.ubicaciones
      .filter((u) => !u.bloqueada)
      .filter((u) => nivelFiltro === 'TODOS' || inferirNivelUbicacion(u) === nivelFiltro)
      .sort(compararUbicacionesPorNivel);
  }, [db.ubicaciones, nivelFiltro]);

  const setUbicacionesElegibles = useMemo(
    () => new Set(ubicacionesElegibles.map((u) => u.id)),
    [ubicacionesElegibles]
  );

  // Operarios y personal activo
  const operariosActivos = useMemo(() => {
    const activos = db.usuarios.filter((u) => u.activo);
    const operadores = activos.filter((u) => u.rol === 'Operador');
    const otros = activos.filter((u) => u.rol !== 'Operador');
    return { operadores, otros, todos: [...operadores, ...otros] };
  }, [db.usuarios]);

  const operarioSeleccionado = useMemo(() => {
    const match = operariosActivos.todos.find((u) => u.id === operarioId);
    if (match) return match;
    return operariosActivos.operadores[0] ?? operariosActivos.todos[0] ?? null;
  }, [operariosActivos, operarioId]);

  // Inventario agrupado por ubicación y por SKU filtrado por nivelFiltro y no bloqueadas
  const invPorUbicacion = useMemo(() => {
    const mapa = new Map<string, typeof db.inventario>();
    db.inventario
      .filter((i) => i.cantidad > 0 && setUbicacionesElegibles.has(i.ubicacion_id))
      .forEach((i) => {
        const arr = mapa.get(i.ubicacion_id) ?? [];
        arr.push(i);
        mapa.set(i.ubicacion_id, arr);
      });
    return mapa;
  }, [db.inventario, setUbicacionesElegibles]);

  const resumenPorSku = useMemo(() => {
    const mapa = new Map<string, { ubicaciones: Set<string>; cantidad: number; volumen: number }>();
    db.inventario
      .filter((i) => i.cantidad > 0 && setUbicacionesElegibles.has(i.ubicacion_id))
      .forEach((i) => {
        const cur = mapa.get(i.codigo) ?? { ubicaciones: new Set<string>(), cantidad: 0, volumen: 0 };
        cur.ubicaciones.add(i.ubicacion_id);
        cur.cantidad += i.cantidad;
        cur.volumen += calcularVolumenTotal(i.volumen_unitario, i.cantidad);
        mapa.set(i.codigo, cur);
      });
    return mapa;
  }, [db.inventario, setUbicacionesElegibles]);

  const bodegasVisibles = useMemo(
    () =>
      bodegaFiltro === 'TODAS'
        ? db.bodegas
        : db.bodegas.filter((b) => b.codigo === bodegaFiltro),
    [db.bodegas, bodegaFiltro]
  );

  const productosFiltrados = useMemo(() => {
    const q = busquedaSku.trim().toLowerCase();
    if (!q) return db.productos;
    return db.productos.filter(
      (p) =>
        p.codigo.toLowerCase().includes(q) ||
        p.cod_adic.toLowerCase().includes(q) ||
        p.descripcion.toLowerCase().includes(q) ||
        p.familia.toLowerCase().includes(q)
    );
  }, [db.productos, busquedaSku]);

  // Generar líneas previas según nivelFiltro y criterio (Ubicaciones o SKU)
  const lineasPrevias: TareaInventarioLinea[] = useMemo(() => {
    if (tipo === 'UBICACIONES') {
      const elegidasValidas = ubicacionesElegidas
        .filter((id) => setUbicacionesElegibles.has(id))
        .sort((a, b) => {
          const ua = ubicacionPorId.get(a);
          const ub = ubicacionPorId.get(b);
          if (ua && ub) return compararUbicacionesPorNivel(ua, ub);
          return a.localeCompare(b);
        });
      if (elegidasValidas.length === 0) return [];

      const resultado: TareaInventarioLinea[] = [];
      elegidasValidas.forEach((ubiId) => {
        const itemsUbi = invPorUbicacion.get(ubiId) ?? [];
        if (itemsUbi.length === 0) {
          resultado.push({
            id: `ti-${ubiId}-vacia`,
            ubicacion_id: ubiId,
            cliente_id: '',
            cliente_nombre: 'Ubicación sin stock en sistema',
            codigo: 'VACIA',
            cod_adic: '—',
            descripcion: 'Verificación física de ubicación vacía',
            um: 'UND',
            almacen_estado: 'Disponible',
            stock_sistema: 0,
            stock_contado: null,
            diferencia: null,
            volumen_unitario: 0,
            volumen_sistema: 0,
            volumen_contado: null,
            observacion: '',
          });
        } else {
          itemsUbi.forEach((inv) => {
            const prod = db.productos.find((p) => p.codigo === inv.codigo);
            const vu =
              inv.volumen_unitario > 0 ? inv.volumen_unitario : obtenerVolumenUnitario(prod, inv.um);
            resultado.push({
              id: `ti-${inv.id}`,
              ubicacion_id: inv.ubicacion_id,
              cliente_id: inv.cliente_id,
              cliente_nombre: inv.cliente_nombre,
              codigo: inv.codigo,
              cod_adic: inv.cod_adic,
              descripcion: inv.descripcion,
              um: inv.um,
              almacen_estado: inv.almacen_estado,
              stock_sistema: inv.cantidad,
              stock_contado: null,
              diferencia: null,
              volumen_unitario: vu,
              volumen_sistema: calcularVolumenTotal(vu, inv.cantidad),
              volumen_contado: null,
              observacion: '',
            });
          });
        }
      });
      return resultado;
    }

    // Por SKU dentro del nivelFiltro elegido
    if (skusElegidos.length === 0) return [];
    const setSkus = new Set(skusElegidos);
    return db.inventario
      .filter(
        (inv) =>
          inv.cantidad > 0 &&
          setSkus.has(inv.codigo) &&
          setUbicacionesElegibles.has(inv.ubicacion_id)
      )
      .sort((a, b) => {
        const ua = ubicacionPorId.get(a.ubicacion_id);
        const ub = ubicacionPorId.get(b.ubicacion_id);
        if (ua && ub) return compararUbicacionesPorNivel(ua, ub);
        return a.ubicacion_id.localeCompare(b.ubicacion_id);
      })
      .map((inv) => {
        const prod = db.productos.find((p) => p.codigo === inv.codigo);
        const vu =
          inv.volumen_unitario > 0 ? inv.volumen_unitario : obtenerVolumenUnitario(prod, inv.um);
        return {
          id: `ti-${inv.id}`,
          ubicacion_id: inv.ubicacion_id,
          cliente_id: inv.cliente_id,
          cliente_nombre: inv.cliente_nombre,
          codigo: inv.codigo,
          cod_adic: inv.cod_adic,
          descripcion: inv.descripcion,
          um: inv.um,
          almacen_estado: inv.almacen_estado,
          stock_sistema: inv.cantidad,
          stock_contado: null,
          diferencia: null,
          volumen_unitario: vu,
          volumen_sistema: calcularVolumenTotal(vu, inv.cantidad),
          volumen_contado: null,
          observacion: '',
        };
      });
  }, [
    tipo,
    ubicacionesElegidas,
    skusElegidos,
    invPorUbicacion,
    db.inventario,
    db.productos,
    setUbicacionesElegibles,
    ubicacionPorId,
  ]);

  const volumenPrevioTotal = useMemo(
    () => Number(lineasPrevias.reduce((acc, l) => acc + l.volumen_sistema, 0).toFixed(4)),
    [lineasPrevias]
  );

  // Órdenes visibles según rol
  const ordenesVisibles = useMemo(() => {
    return db.ordenesInventario.filter((o) => {
      if (!puedeDesignar && o.operario_id !== sesion.id && o.operario_nombre !== sesion.nombre) {
        return false;
      }
      if (filtroEstado !== 'TODOS' && o.estado !== filtroEstado) return false;
      return true;
    });
  }, [db.ordenesInventario, puedeDesignar, sesion.id, sesion.nombre, filtroEstado]);

  const ordenActiva: OrdenInventario | null = useMemo(
    () => db.ordenesInventario.find((o) => o.id === ordenActivaId) ?? null,
    [db.ordenesInventario, ordenActivaId]
  );

  function cambiarNivelFiltro(nuevo: FiltroNivelInventario) {
    setNivelFiltro(nuevo);
    setUbicacionesElegidas((prev) =>
      prev.filter((id) => {
        const u = ubicacionPorId.get(id);
        if (!u || u.bloqueada) return false;
        return nuevo === 'TODOS' || inferirNivelUbicacion(u) === nuevo;
      })
    );
  }

  function toggleUbicacion(ubiId: string) {
    setUbicacionesElegidas((prev) =>
      prev.includes(ubiId) ? prev.filter((id) => id !== ubiId) : [...prev, ubiId]
    );
  }

  function toggleSku(codigo: string) {
    setSkusElegidos((prev) =>
      prev.includes(codigo) ? prev.filter((c) => c !== codigo) : [...prev, codigo]
    );
  }

  function seleccionarUbicacionesVisibles() {
    const visibles = ubicacionesElegibles
      .filter((u) => bodegaFiltro === 'TODAS' || u.bodega === bodegaFiltro)
      .filter((u) => !soloConStock || (invPorUbicacion.get(u.id)?.length ?? 0) > 0)
      .map((u) => u.id);
    setUbicacionesElegidas((prev) => Array.from(new Set([...prev, ...visibles])));
  }

  function seleccionarSkusVisibles() {
    const codigos = productosFiltrados
      .filter((p) => (resumenPorSku.get(p.codigo)?.cantidad ?? 0) > 0)
      .map((p) => p.codigo);
    setSkusElegidos((prev) => Array.from(new Set([...prev, ...codigos])));
  }

  async function handleExportarPlantillaDesignacion() {
    if (tipo === 'UBICACIONES') {
      const ejemplos = ubicacionesElegibles.slice(0, 4).map((u) => [u.id]);
      await exportarPlantillaExcel(
        `plantilla-inventario-ubicaciones-${nivelFiltro.toLowerCase()}.xlsx`,
        ['UBICACION'],
        ejemplos.length > 0 ? ejemplos : [['B01-01-01-01']],
        'InventarioUbicaciones'
      );
    } else {
      const ejemplos = db.productos.slice(0, 4).map((p) => [p.codigo]);
      await exportarPlantillaExcel(
        `plantilla-inventario-sku-${nivelFiltro.toLowerCase()}.xlsx`,
        ['SKU'],
        ejemplos.length > 0 ? ejemplos : [['SKU-001']],
        'InventarioSKU'
      );
    }
    onNotify('Plantilla Excel de inventario descargada.', 'info');
  }

  function handleImportarDesignacionExcel(rows: Record<string, string>[]) {
    if (tipo === 'UBICACIONES') {
      const seleccionadas: string[] = [];
      let omitidas = 0;

      rows.forEach((row) => {
        const ubiRaw = leerCampo(row, [
          'UBICACION',
          'UBICACION_ID',
          'CRITERIO',
          'CODIGO',
        ]).toUpperCase();
        if (setUbicacionesElegibles.has(ubiRaw)) {
          seleccionadas.push(ubiRaw);
        } else if (ubiRaw) {
          omitidas++;
        }
      });

      const unicas = Array.from(new Set(seleccionadas));
      if (unicas.length === 0) {
        onNotify(
          `Ninguna ubicación del Excel pertenece al filtro activo (${etiquetaNivelFiltro(nivelFiltro)}) o están bloqueadas.`,
          'error'
        );
        return;
      }
      setUbicacionesElegidas((prev) => Array.from(new Set([...prev, ...unicas])));
      onNotify(
        omitidas > 0
          ? `${unicas.length} ubicaciones seleccionadas (${omitidas} omitidas por nivel/bloqueo).`
          : `${unicas.length} ubicaciones cargadas desde Excel.`,
        omitidas > 0 ? 'info' : 'success'
      );
    } else {
      const prodPorCod = new Set(db.productos.map((p) => p.codigo.toUpperCase()));
      const seleccionadas: string[] = [];
      let omitidos = 0;

      rows.forEach((row) => {
        const skuRaw = leerCampo(row, ['SKU', 'CODIGO', 'CRITERIO', 'PRODUCTO']).toUpperCase();
        if (prodPorCod.has(skuRaw)) {
          seleccionadas.push(skuRaw);
        } else if (skuRaw) {
          omitidos++;
        }
      });

      const unicos = Array.from(new Set(seleccionadas));
      if (unicos.length === 0) {
        onNotify('No se encontraron SKUs registrados en el archivo importado.', 'error');
        return;
      }
      setSkusElegidos((prev) => Array.from(new Set([...prev, ...unicos])));
      onNotify(
        omitidos > 0
          ? `${unicos.length} SKUs seleccionados (${omitidos} no registrados).`
          : `${unicos.length} SKUs cargados desde Excel.`,
        omitidos > 0 ? 'info' : 'success'
      );
    }
  }

  async function handleExportarHojaConteo() {
    if (!ordenActiva) return;
    const rows = ordenActiva.items.map((it) => {
      const borrador = borradorConteo[it.id];
      const cantStr =
        borrador?.cant ?? (it.stock_contado !== null ? String(it.stock_contado) : '');
      const cantNum = cantStr !== '' ? parseFloat(cantStr) : '';
      return [
        it.ubicacion_id,
        it.codigo,
        it.descripcion,
        it.stock_sistema,
        typeof cantNum === 'number' && !Number.isNaN(cantNum) ? cantNum : '',
        borrador?.obs ?? it.observacion ?? '',
      ];
    });
    await exportarPlantillaExcel(
      `hoja-conteo-${ordenActiva.codigo}.xlsx`,
      ['UBICACION', 'SKU', 'DESCRIPCION', 'STOCK_SISTEMA', 'STOCK_CONTADO', 'OBSERVACION'],
      rows,
      'Conteo'
    );
    onNotify(`Hoja de conteo ${ordenActiva.codigo} descargada.`, 'info');
  }

  function handleImportarConteoExcel(rows: Record<string, string>[]) {
    if (!ordenActiva) return;
    const editable = ordenActiva.estado === 'ASIGNADO' || ordenActiva.estado === 'EN_PROCESO';
    if (!editable) {
      onNotify('Esta orden ya está cerrada y no admite cambios de conteo.', 'error');
      return;
    }

    const nextBorrador = { ...borradorConteo };
    let actualizados = 0;

    rows.forEach((row) => {
      const ubiRaw = leerCampo(row, ['UBICACION', 'UBICACION_ID']).toUpperCase();
      const skuRaw = leerCampo(row, ['SKU', 'CODIGO']).toUpperCase();
      const cantRaw = leerCampo(row, ['STOCK_CONTADO', 'CONTADO', 'CONTEO', 'CANTIDAD']).replace(
        ',',
        '.'
      );
      const obsRaw = leerCampo(row, ['OBSERVACION', 'OBSERVACIONES', 'OBS', 'NOTA']);

      const match = ordenActiva.items.find(
        (it) =>
          it.ubicacion_id.toUpperCase() === ubiRaw && it.codigo.toUpperCase() === skuRaw
      );
      if (!match) return;

      const parsed = parseFloat(cantRaw);
      if (cantRaw === '' || Number.isNaN(parsed) || parsed < 0) return;

      nextBorrador[match.id] = {
        cant: String(Number(parsed.toFixed(2))),
        obs: obsRaw || nextBorrador[match.id]?.obs || '',
      };
      actualizados++;
    });

    if (actualizados === 0) {
      onNotify(
        'No se encontraron coincidencias válidas (UBICACION + SKU + STOCK_CONTADO) para esta orden.',
        'error'
      );
      return;
    }

    setBorradorConteo(nextBorrador);
    onNotify(`${actualizados} líneas de conteo físico cargadas desde Excel. Revisa y guarda.`);
  }

  function handleDesignarInventario() {
    if (!puedeDesignar) {
      onNotify('Solo Administradores o Supervisores pueden designar inventarios.', 'error');
      return;
    }
    if (!operarioSeleccionado) {
      onNotify('Registra o selecciona un operario para asignar el inventario.', 'error');
      return;
    }
    if (fecha < hoy) {
      onNotify('La fecha programada no puede ser anterior a hoy.', 'error');
      return;
    }
    const criterios = tipo === 'UBICACIONES' ? ubicacionesElegidas : skusElegidos;
    if (criterios.length === 0) {
      onNotify(
        tipo === 'UBICACIONES'
          ? `Selecciona al menos una ubicación en ${etiquetaNivelFiltro(nivelFiltro)} para inventariar.`
          : 'Selecciona al menos un SKU para inventariar.',
        'error'
      );
      return;
    }
    if (lineasPrevias.length === 0) {
      onNotify(
        `Los SKUs seleccionados no tienen stock activo en ${etiquetaNivelFiltro(nivelFiltro)}.`,
        'error'
      );
      return;
    }

    onCrearOrdenInventario({
      fecha,
      tipo,
      nivelFiltro,
      criterios,
      operarioId: operarioSeleccionado.id,
      operarioNombre: operarioSeleccionado.nombre,
      observaciones: observaciones.trim(),
      items: lineasPrevias.map((it, idx) => ({
        ...it,
        id: `invl-${Date.now()}-${idx}`,
      })),
    });

    setUbicacionesElegidas([]);
    setSkusElegidos([]);
    setObservaciones('');
  }

  function abrirOrdenConteo(orden: OrdenInventario) {
    setOrdenActivaId(orden.id);
    const inicial: Record<string, { cant: string; obs: string }> = {};
    orden.items.forEach((it) => {
      inicial[it.id] = {
        cant:
          it.stock_contado !== null && it.stock_contado !== undefined
            ? String(it.stock_contado)
            : '',
        obs: it.observacion ?? '',
      };
    });
    setBorradorConteo(inicial);
  }

  function guardarConteoOrden(finalizar: boolean) {
    if (!ordenActiva) return;

    const itemsActualizados: TareaInventarioLinea[] = ordenActiva.items.map((it) => {
      const entry = borradorConteo[it.id];
      const rawCant = entry?.cant?.trim() ?? '';
      const contado = rawCant === '' ? null : Number(parseFloat(rawCant).toFixed(2));
      const valido = contado !== null && !Number.isNaN(contado) && contado >= 0 ? contado : null;
      return {
        ...it,
        stock_contado: valido,
        diferencia: valido !== null ? Number((valido - it.stock_sistema).toFixed(2)) : null,
        volumen_contado:
          valido !== null ? calcularVolumenTotal(it.volumen_unitario, valido) : null,
        observacion: entry?.obs?.trim() ?? '',
      };
    });

    if (finalizar && itemsActualizados.some((it) => it.stock_contado === null)) {
      onNotify('Completa el conteo físico en todas las líneas antes de finalizar.', 'error');
      return;
    }

    onActualizarConteo(ordenActiva.id, itemsActualizados, finalizar);
  }

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Inventarios y Conteos Cíclicos
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {puedeDesignar
              ? 'Primero selecciona si el conteo es en Nivel Bajo o Nivel Alto, luego designa ubicaciones o SKUs al operario (manual o por Excel).'
              : 'Ejecuta los inventarios asignados registrando el conteo físico manualmente o importando tu hoja Excel.'}
          </p>
        </div>
        {puedeDesignar && (
          <div className="text-right">
            <span className="block text-[11px] font-medium text-slate-500">Próxima orden</span>
            <span className="font-mono text-sm font-bold text-sky-700">{proximoCodigo}</span>
          </div>
        )}
      </div>

      {/* PANEL DE DESIGNACIÓN (SOLO ADMINISTRADOR O SUPERVISOR) */}
      {puedeDesignar && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
          {/* PASO 01: NIVEL BAJO O ALTO PRIMERO */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-sky-700" />
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    01. Selecciona el Nivel de Inventario (Bajo o Alto) *
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Define primero si el operario contará posiciones de nivel bajo (piso / picking) o nivel alto (altura / reserva).
                  </p>
                </div>
              </div>
              {conteoPorNivel.bloqueadas > 0 && (
                <span className="text-[11px] font-medium text-amber-700">
                  {conteoPorNivel.bloqueadas} ubicaciones bloqueadas excluidas
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => cambiarNivelFiltro('BAJO')}
                className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors duration-100 ${
                  nivelFiltro === 'BAJO'
                    ? 'border-emerald-700 bg-emerald-50 ring-1 ring-emerald-700'
                    : 'border-slate-200 bg-white hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="font-display text-xs font-bold text-slate-900">Nivel Bajo</div>
                  <div className="text-[11px] text-slate-500">Piso y nivel 01 de racks</div>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-emerald-700">
                  {conteoPorNivel.bajo}
                </span>
              </button>

              <button
                type="button"
                onClick={() => cambiarNivelFiltro('ALTO')}
                className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors duration-100 ${
                  nivelFiltro === 'ALTO'
                    ? 'border-amber-600 bg-amber-50 ring-1 ring-amber-600'
                    : 'border-slate-200 bg-white hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="font-display text-xs font-bold text-slate-900">Nivel Alto</div>
                  <div className="text-[11px] text-slate-500">Alturas superiores (reserva)</div>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-amber-700">
                  {conteoPorNivel.alto}
                </span>
              </button>

              <button
                type="button"
                onClick={() => cambiarNivelFiltro('TODOS')}
                className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors duration-100 ${
                  nivelFiltro === 'TODOS'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-900 hover:border-slate-400'
                }`}
              >
                <div>
                  <div className="font-display text-xs font-bold">Ambos Niveles</div>
                  <div
                    className={`text-[11px] ${
                      nivelFiltro === 'TODOS' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Bajo primero, luego Alto
                  </div>
                </div>
                <span
                  className={`font-mono text-sm font-bold tabular-nums ${
                    nivelFiltro === 'TODOS' ? 'text-sky-300' : 'text-slate-800'
                  }`}
                >
                  {conteoPorNivel.todos}
                </span>
              </button>
            </div>
          </div>

          {/* PASO 02: MODALIDAD Y PARÁMETROS */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                02. Designar Inventario a Operario ({etiquetaNivelFiltro(nivelFiltro)})
              </h2>
              <p className="text-xs text-slate-500">
                Elige la modalidad (Por Ubicaciones o Por SKU) o importa la lista desde Excel.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ExcelImportExportBar
                onExportTemplate={handleExportarPlantillaDesignacion}
                onImportRows={handleImportarDesignacionExcel}
                onError={(msg) => onNotify(msg, 'error')}
              />
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setTipo('UBICACIONES')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors duration-100 whitespace-nowrap ${
                    tipo === 'UBICACIONES'
                      ? 'bg-white font-semibold text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>Por Ubicaciones</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTipo('SKU')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors duration-100 whitespace-nowrap ${
                    tipo === 'SKU'
                      ? 'bg-white font-semibold text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Boxes className="h-3.5 w-3.5" />
                  <span>Por SKU</span>
                </button>
              </div>
            </div>
          </div>

          {/* Parámetros de la Orden */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="inv-operario" className="text-xs font-semibold text-slate-700">
                  Operario Designado *
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={onIrAUsuarios}
                    className="font-semibold text-sky-700 hover:text-sky-900"
                  >
                    Gestionar equipo
                  </button>
                </div>
              </div>
              <select
                id="inv-operario"
                value={operarioSeleccionado?.id ?? ''}
                onChange={(e) => setOperarioId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                {operariosActivos.todos.length === 0 ? (
                  <option value="">
                    Crea usuarios en Configuración → Usuarios para asignarlos aquí
                  </option>
                ) : (
                  <>
                    {operariosActivos.operadores.length > 0 && (
                      <optgroup label="Operarios de Almacén">
                        {operariosActivos.operadores.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.nombre} ({u.usuario}) — Operador
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {operariosActivos.otros.length > 0 && (
                      <optgroup label="Supervisores / Administradores">
                        {operariosActivos.otros.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.nombre} ({u.usuario}) — {u.rol}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </>
                )}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="inv-fecha" className="mb-1 block text-xs font-semibold text-slate-700">
                Fecha Programada *
              </label>
              <input
                id="inv-fecha"
                type="date"
                min={hoy}
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="inv-obs" className="mb-1 block text-xs font-semibold text-slate-700">
                Instrucciones para el Operario
              </label>
              <input
                id="inv-obs"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Ej: Validar cajas selladas y reportar mermas"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </div>
          </div>

          {/* SELECTOR POR UBICACIONES O POR SKU */}
          {tipo === 'UBICACIONES' ? (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    03. Ubicaciones activas en {etiquetaNivelFiltro(nivelFiltro)}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono font-semibold text-sky-700">
                    {ubicacionesElegidas.length} seleccionadas
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={bodegaFiltro}
                    onChange={(e) => setBodegaFiltro(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium outline-none focus:border-slate-900"
                  >
                    <option value="TODAS">Todas las bodegas</option>
                    {db.bodegas.map((b) => (
                      <option key={b.codigo} value={b.codigo}>
                        {b.codigo} — {b.nombre}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSoloConStock((prev) => !prev)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                      soloConStock
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Solo con stock
                  </button>
                  <button
                    type="button"
                    onClick={seleccionarUbicacionesVisibles}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Seleccionar visibles
                  </button>
                  {ubicacionesElegidas.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setUbicacionesElegidas([])}
                      className="text-xs font-semibold text-red-600 hover:text-red-800 whitespace-nowrap"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                {bodegasVisibles.map((bod) => {
                  const ubis = ubicacionesElegibles
                    .filter((u) => u.bodega === bod.codigo)
                    .filter((u) => !soloConStock || (invPorUbicacion.get(u.id)?.length ?? 0) > 0);
                  if (ubis.length === 0) return null;
                  return (
                    <div key={bod.codigo} className="space-y-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">{bod.codigo}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-medium text-slate-700">{bod.nombre}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          ({ubis.length} ubic.)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                        {ubis.map((u) => {
                          const itemsUbi = invPorUbicacion.get(u.id) ?? [];
                          const elegida = ubicacionesElegidas.includes(u.id);
                          const totalU = itemsUbi.reduce((acc, x) => acc + x.cantidad, 0);
                          const totalVol = itemsUbi.reduce(
                            (acc, x) => acc + calcularVolumenTotal(x.volumen_unitario, x.cantidad),
                            0
                          );
                          const nivel = inferirNivelUbicacion(u);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => toggleUbicacion(u.id)}
                              className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors duration-100 ${
                                elegida
                                  ? 'border-sky-600 bg-sky-50 ring-1 ring-sky-600'
                                  : 'border-slate-200 bg-white hover:border-slate-400'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className={`font-mono text-[11px] font-bold ${
                                    elegida ? 'text-sky-800' : 'text-slate-900'
                                  }`}
                                >
                                  {u.id}
                                </span>
                                {elegida ? (
                                  <Check className="h-3.5 w-3.5 text-sky-700" />
                                ) : (
                                  <span
                                    className={`font-mono text-[9px] font-bold ${
                                      nivel === 'BAJO' ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {nivel}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1.5 text-[11px]">
                                {itemsUbi.length > 0 ? (
                                  <div className="flex items-baseline justify-between font-mono tabular-nums">
                                    <span className="font-semibold text-slate-800">
                                      {totalU} ({itemsUbi.length})
                                    </span>
                                    <span className="text-[10px] text-sky-700">
                                      {formatearVolumen(totalVol)} m³
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">Vacía en sistema</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {ubicacionesElegibles.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No existen ubicaciones activas configuradas para {etiquetaNivelFiltro(nivelFiltro)}.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    03. Selecciona los SKUs a inventariar en {etiquetaNivelFiltro(nivelFiltro)}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono font-semibold text-sky-700">
                    {skusElegidos.length} SKUs seleccionados
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={busquedaSku}
                      onChange={(e) => setBusquedaSku(e.target.value)}
                      placeholder="Buscar SKU, cód. adic. o descripción..."
                      className="rounded-lg border border-slate-300 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={seleccionarSkusVisibles}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Seleccionar con stock
                  </button>
                  {skusElegidos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSkusElegidos([])}
                      className="text-xs font-semibold text-red-600 hover:text-red-800 whitespace-nowrap"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {productosFiltrados.map((p) => {
                  const stats = resumenPorSku.get(p.codigo);
                  const elegido = skusElegidos.includes(p.codigo);
                  const vu = obtenerVolumenUnitario(p, p.um);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleSku(p.codigo)}
                      className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors duration-100 ${
                        elegido
                          ? 'border-sky-600 bg-sky-50 ring-1 ring-sky-600'
                          : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {p.codigo}
                          </span>
                          {p.cod_adic && (
                            <span className="font-mono text-[11px] text-slate-400">
                              {p.cod_adic}
                            </span>
                          )}
                        </div>
                        {elegido && <Check className="h-4 w-4 text-sky-700" />}
                      </div>
                      <p className="mt-1 truncate text-xs font-medium text-slate-700">
                        {p.descripcion}
                      </p>
                      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 font-mono text-[11px] tabular-nums">
                        <span className="text-slate-600">
                          {stats
                            ? `${stats.ubicaciones.size} ubic. · ${stats.cantidad} ${p.um}`
                            : `Sin stock en ${etiquetaNivelFiltro(nivelFiltro)}`}
                        </span>
                        <span className="font-semibold text-sky-700">
                          {formatearVolumen(vu)} m³/{p.um}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pie de acción de designación */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div className="text-xs text-slate-600">
              Nivel:{' '}
              <strong className="font-semibold text-slate-900">
                {etiquetaNivelFiltro(nivelFiltro)}
              </strong>
              <span className="mx-1.5 text-slate-300">·</span>
              Alcance:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {lineasPrevias.length} líneas
              </strong>
              <span className="mx-1.5 text-slate-300">·</span>
              Volumen sistema:{' '}
              <strong className="font-mono tabular-nums text-sky-700">
                {formatearVolumen(volumenPrevioTotal)} m³
              </strong>
            </div>

            <button
              type="button"
              onClick={handleDesignarInventario}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-sky-700 whitespace-nowrap"
            >
              <ClipboardList className="h-4 w-4" />
              <span>Designar Inventario ({proximoCodigo})</span>
            </button>
          </div>
        </section>
      )}

      {/* MESA DE CONTEO ACTIVO (CUANDO SE ABRE UNA ORDEN) */}
      {ordenActiva && (
        <section className="overflow-hidden rounded-xl border border-slate-900 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="font-mono font-bold text-sky-400">{ordenActiva.codigo}</span>
                <span>·</span>
                <span className="font-semibold text-white">
                  {etiquetaNivelFiltro(ordenActiva.nivel_filtro ?? 'TODOS')}
                </span>
                <span>·</span>
                <span>
                  {ordenActiva.tipo === 'UBICACIONES' ? 'Por Ubicaciones' : 'Por SKU'}
                </span>
                <span>·</span>
                <span>Operario: {ordenActiva.operario_nombre}</span>
                <span>·</span>
                <span>Asignado por: {ordenActiva.asignado_por}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {ordenActiva.observaciones || 'Ingresa las cantidades físicas encontradas o importa la hoja Excel de conteo.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(ordenActiva.estado === 'ASIGNADO' || ordenActiva.estado === 'EN_PROCESO') && (
                <ExcelImportExportBar
                  onExportTemplate={handleExportarHojaConteo}
                  onImportRows={handleImportarConteoExcel}
                  onError={(msg) => onNotify(msg, 'error')}
                  templateLabel="Hoja Conteo Excel"
                  importLabel="Importar Conteo"
                />
              )}
              <button
                type="button"
                onClick={() => setOrdenActivaId(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap"
              >
                Cerrar mesa
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Ubicación</th>
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-4 py-3 font-semibold">SKU / Descripción</th>
                  <th className="px-4 py-3 text-right font-semibold">Sistema</th>
                  <th className="px-4 py-3 text-right font-semibold">Conteo Físico</th>
                  <th className="px-4 py-3 text-right font-semibold">Diferencia</th>
                  <th className="px-4 py-3 text-right font-semibold">Vol. Contado</th>
                  <th className="px-4 py-3 font-semibold">Observación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ordenActiva.items.map((it) => {
                  const editable =
                    ordenActiva.estado === 'ASIGNADO' || ordenActiva.estado === 'EN_PROCESO';
                  const borrador = borradorConteo[it.id] ?? {
                    cant: it.stock_contado !== null ? String(it.stock_contado) : '',
                    obs: it.observacion ?? '',
                  };
                  const numContado =
                    borrador.cant.trim() === '' ? null : parseFloat(borrador.cant);
                  const dif =
                    numContado !== null && !Number.isNaN(numContado)
                      ? Number((numContado - it.stock_sistema).toFixed(2))
                      : null;
                  const volCont =
                    numContado !== null && !Number.isNaN(numContado)
                      ? calcularVolumenTotal(it.volumen_unitario, numContado)
                      : null;

                  return (
                    <tr key={it.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold text-sky-700 whitespace-nowrap">
                        {it.ubicacion_id}
                      </td>
                      <td className="max-w-[140px] truncate px-4 py-2.5 text-slate-700">
                        {it.cliente_nombre}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono font-bold text-slate-900">{it.codigo}</span>
                        {it.cod_adic && it.cod_adic !== '—' && (
                          <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                            {it.cod_adic}
                          </span>
                        )}
                        <p className="text-[11px] text-slate-500">{it.descripcion}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                        {it.stock_sistema} {it.um}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {editable ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={borrador.cant}
                            onChange={(e) =>
                              setBorradorConteo((prev) => ({
                                ...prev,
                                [it.id]: { ...borrador, cant: e.target.value },
                              }))
                            }
                            placeholder="0"
                            className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs tabular-nums outline-none focus:border-slate-900"
                          />
                        ) : (
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {it.stock_contado ?? '—'} {it.um}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          dif === null
                            ? 'text-slate-400'
                            : dif === 0
                              ? 'text-emerald-700'
                              : dif > 0
                                ? 'text-sky-700'
                                : 'text-red-600'
                        }`}
                      >
                        {dif === null ? '—' : `${dif > 0 ? '+' : ''}${dif}`}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {volCont !== null ? `${formatearVolumen(volCont)} m³` : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        {editable ? (
                          <input
                            value={borrador.obs}
                            onChange={(e) =>
                              setBorradorConteo((prev) => ({
                                ...prev,
                                [it.id]: { ...borrador, obs: e.target.value },
                              }))
                            }
                            placeholder="Nota opcional..."
                            className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
                          />
                        ) : (
                          <span className="text-slate-500">{it.observacion || '—'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            <span className="text-xs text-slate-600">
              Estado actual:{' '}
              <strong className="font-semibold text-slate-900">{ordenActiva.estado}</strong>
              {ordenActiva.ajuste_aplicado && (
                <span className="ml-2 font-semibold text-emerald-700">
                  · Ajustes aplicados al stock
                </span>
              )}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {(ordenActiva.estado === 'ASIGNADO' || ordenActiva.estado === 'EN_PROCESO') && (
                <>
                  <button
                    type="button"
                    onClick={() => guardarConteoOrden(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Guardar Avance</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => guardarConteoOrden(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Finalizar Conteo</span>
                  </button>
                </>
              )}

              {puedeDesignar &&
                ordenActiva.estado === 'COMPLETADO' &&
                !ordenActiva.ajuste_aplicado &&
                ordenActiva.items.some(
                  (i) => i.diferencia !== null && i.diferencia !== 0 && i.codigo !== 'VACIA'
                ) && (
                  <button
                    type="button"
                    onClick={() => setOrdenAAjustar(ordenActiva.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Aplicar Ajustes al Stock</span>
                  </button>
                )}
            </div>
          </div>
        </section>
      )}

      {/* LISTADO DE ÓRDENES DE INVENTARIO */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-sm font-bold text-slate-900">
            {puedeDesignar ? 'Órdenes de Inventario Designadas' : 'Mis Inventarios Asignados'}
          </h2>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            {(['TODOS', 'ASIGNADO', 'EN_PROCESO', 'COMPLETADO'] as const).map((est) => (
              <button
                key={est}
                type="button"
                onClick={() => setFiltroEstado(est)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors duration-100 whitespace-nowrap ${
                  filtroEstado === est
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {est === 'TODOS'
                  ? 'Todos'
                  : est === 'ASIGNADO'
                    ? 'Asignados'
                    : est === 'EN_PROCESO'
                      ? 'En proceso'
                      : 'Completados'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Orden</th>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Nivel</th>
                <th className="px-4 py-3 font-semibold">Modalidad / Alcance</th>
                <th className="px-4 py-3 font-semibold">Operario</th>
                <th className="px-4 py-3 text-right font-semibold">Avance</th>
                <th className="px-4 py-3 text-right font-semibold">Dif. Neta</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 text-center font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ordenesVisibles.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    {puedeDesignar
                      ? 'Aún no hay inventarios designados. Elige Nivel Bajo o Alto arriba y asigna ubicaciones o SKUs a un operario.'
                      : 'No tienes inventarios asignados en este momento.'}
                  </td>
                </tr>
              ) : (
                ordenesVisibles.map((ord) => {
                  const contados = ord.items.filter((i) => i.stock_contado !== null).length;
                  const difTotal = Number(
                    ord.items.reduce((acc, i) => acc + (i.diferencia ?? 0), 0).toFixed(2)
                  );
                  const criteriosResumen =
                    ord.criterios.length <= 3
                      ? ord.criterios.join(', ')
                      : `${ord.criterios.slice(0, 3).join(', ')} +${ord.criterios.length - 3}`;
                  const nivelOrd = ord.nivel_filtro ?? 'TODOS';

                  return (
                    <tr key={ord.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {ord.codigo}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {ord.fecha}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-bold whitespace-nowrap">
                        <span
                          className={
                            nivelOrd === 'BAJO'
                              ? 'text-emerald-700'
                              : nivelOrd === 'ALTO'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }
                        >
                          {nivelOrd === 'BAJO'
                            ? 'BAJO'
                            : nivelOrd === 'ALTO'
                              ? 'ALTO'
                              : 'AMBOS'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-800">
                          {ord.tipo === 'UBICACIONES' ? 'Ubicaciones' : 'SKU'}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {criteriosResumen}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {ord.operario_nombre}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {contados} / {ord.items.length}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          contados === 0
                            ? 'text-slate-400'
                            : difTotal === 0
                              ? 'text-emerald-700'
                              : difTotal > 0
                                ? 'text-sky-700'
                                : 'text-red-600'
                        }`}
                      >
                        {contados === 0 ? '—' : `${difTotal > 0 ? '+' : ''}${difTotal}`}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            ord.estado === 'COMPLETADO'
                              ? 'text-emerald-700'
                              : ord.estado === 'ANULADO'
                                ? 'text-red-600'
                                : ord.estado === 'EN_PROCESO'
                                  ? 'text-sky-700'
                                  : 'text-amber-700'
                          }`}
                        >
                          {ord.estado === 'ASIGNADO'
                            ? 'Asignado'
                            : ord.estado === 'EN_PROCESO'
                              ? 'En proceso'
                              : ord.estado === 'COMPLETADO'
                                ? ord.ajuste_aplicado
                                  ? 'Completado (Ajustado)'
                                  : 'Completado'
                                : 'Anulado'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => abrirOrdenConteo(ord)}
                            className="font-semibold text-sky-700 hover:text-sky-900"
                          >
                            {ord.estado === 'ASIGNADO' || ord.estado === 'EN_PROCESO'
                              ? 'Contar'
                              : 'Ver detalle'}
                          </button>
                          {puedeDesignar &&
                            (ord.estado === 'ASIGNADO' || ord.estado === 'EN_PROCESO') && (
                              <button
                                type="button"
                                onClick={() => setOrdenAAnular(ord.id)}
                                className="inline-flex items-center gap-1 font-semibold text-red-600 hover:text-red-800"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Anular</span>
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(ordenAAnular)}
        title="Anular orden de inventario"
        description="Esta orden quedará marcada como anulada y dejará de estar pendiente para el operario."
        confirmLabel="Sí, anular orden"
        destructive
        onCancel={() => setOrdenAAnular(null)}
        onConfirm={() => {
          if (ordenAAnular) onAnularOrdenInventario(ordenAAnular);
          if (ordenActivaId === ordenAAnular) setOrdenActivaId(null);
          setOrdenAAnular(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(ordenAAjustar)}
        title="Aplicar ajustes del inventario físico al stock"
        description="Se actualizarán las existencias del almacén y los volúmenes (m³) según las diferencias contadas, registrando los movimientos de ajuste en el Kardex."
        confirmLabel="Aplicar ajustes"
        onCancel={() => setOrdenAAjustar(null)}
        onConfirm={() => {
          if (ordenAAjustar) onAplicarAjusteInventario(ordenAAjustar);
          setOrdenAAjustar(null);
        }}
      />
    </div>
  );
}
