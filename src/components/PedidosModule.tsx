import { useMemo, useState } from 'react';
import { ArrowRight, ClipboardCheck, Plus, Trash2, XCircle } from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { calcularVolumenTotal, formatearVolumen, obtenerVolumenUnitario } from '../lib/volumen';
import { inferirNivelUbicacion, obtenerFechaHoy } from '../services/wmsStore';
import { UbicacionesStockPicker, type StockSlotSelectable } from './UbicacionesStockPicker';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type { ModuloActivo, PedidoLinea, WmsDatabase } from '../types/wms';

export interface NuevoPedidoPayload {
  fecha: string;
  clienteId: string;
  clienteNombre: string;
  observaciones: string;
  items: PedidoLinea[];
}

interface DemandaSkuPedido {
  id: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  cantidadRequerida: number;
  volumenUnitario: number;
}

interface PedidosModuleProps {
  db: WmsDatabase;
  onCrearPedido: (payload: NuevoPedidoPayload) => void;
  onAnularPedido: (pedidoId: string) => void;
  onNavigate: (modulo: ModuloActivo) => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

export function PedidosModule({
  db,
  onCrearPedido,
  onAnularPedido,
  onNavigate,
  onNotify,
}: PedidosModuleProps) {
  const hoy = obtenerFechaHoy();
  const proximaOrden = `PED-${String(db.correlativoPedido).padStart(6, '0')}`;

  const [clienteId, setClienteId] = useState(db.clientes[0]?.id ?? '');
  const [fecha, setFecha] = useState(hoy);
  const [observaciones, setObservaciones] = useState('');

  // Paso 1: Carga de SKUs (manual o Excel, SIN necesidad de ubicación)
  const [skuCargaInput, setSkuCargaInput] = useState('');
  const [cantCargaInput, setCantCargaInput] = useState('');
  const [skusCargados, setSkusCargados] = useState<DemandaSkuPedido[]>([]);

  // Paso 2: SKU activo para seleccionar ubicaciones (Nivel Bajo -> Nivel Alto)
  const [skuActivo, setSkuActivo] = useState('');
  const [slotId, setSlotId] = useState('');
  const [cantidadPicking, setCantidadPicking] = useState('');

  // Paso 3: Líneas de picking reservadas con ubicación
  const [items, setItems] = useState<PedidoLinea[]>([]);
  const [pedidoAAnular, setPedidoAAnular] = useState<string | null>(null);

  const estadosPermitidos = useMemo(
    () => new Set(db.almacenes.filter((a) => a.permite_despacho).map((a) => a.nombre)),
    [db.almacenes]
  );

  const mapaUbicaciones = useMemo(() => {
    const map = new Map(db.ubicaciones.map((u) => [u.id, u]));
    return map;
  }, [db.ubicaciones]);

  const reservadoPorSlot = useMemo(() => {
    const mapa = new Map<string, number>();
    db.pedidos
      .filter((p) => p.estado === 'PENDIENTE')
      .forEach((p) => {
        p.items.forEach((it) => {
          const key = `${p.cliente_id}|${it.ubicacion_id}|${it.codigo}|${it.um}|${it.almacen_estado}`;
          mapa.set(key, (mapa.get(key) ?? 0) + it.cantidad);
        });
      });
    items.forEach((it) => {
      const key = `${clienteId}|${it.ubicacion_id}|${it.codigo}|${it.um}|${it.almacen_estado}`;
      mapa.set(key, (mapa.get(key) ?? 0) + it.cantidad);
    });
    return mapa;
  }, [db.pedidos, items, clienteId]);

  const reservadoPorSku = useMemo(() => {
    const mapa = new Map<string, number>();
    items.forEach((it) => {
      mapa.set(it.codigo, Number(((mapa.get(it.codigo) ?? 0) + it.cantidad).toFixed(2)));
    });
    return mapa;
  }, [items]);

  // Stock disponible del cliente (solo ubicaciones activas NO bloqueadas)
  const stockDisponibleCliente: StockSlotSelectable[] = useMemo(() => {
    return db.inventario
      .filter((inv) => {
        if (inv.cliente_id !== clienteId || inv.cantidad <= 0) return false;
        if (!estadosPermitidos.has(inv.almacen_estado)) return false;
        const ubi = mapaUbicaciones.get(inv.ubicacion_id);
        if (ubi?.bloqueada) return false;
        return true;
      })
      .map((inv) => {
        const key = `${inv.cliente_id}|${inv.ubicacion_id}|${inv.codigo}|${inv.um}|${inv.almacen_estado}`;
        const reservado = reservadoPorSlot.get(key) ?? 0;
        const disponible = Math.max(0, Number((inv.cantidad - reservado).toFixed(2)));
        const prod = db.productos.find((p) => p.codigo === inv.codigo);
        const volUnit =
          inv.volumen_unitario > 0 ? inv.volumen_unitario : obtenerVolumenUnitario(prod, inv.um);
        const ubi = mapaUbicaciones.get(inv.ubicacion_id);
        const nivel = ubi ? inferirNivelUbicacion(ubi) : 'BAJO';
        return { ...inv, disponible, volumen_unitario: volUnit, nivel };
      })
      .filter((inv) => inv.disponible > 0);
  }, [db.inventario, db.productos, clienteId, estadosPermitidos, mapaUbicaciones, reservadoPorSlot]);

  // Producto autocompletado en Paso 1
  const skuCargaNorm = skuCargaInput.trim().toUpperCase();
  const prodCargaMatch = useMemo(
    () => db.productos.find((p) => p.codigo.toUpperCase() === skuCargaNorm),
    [db.productos, skuCargaNorm]
  );
  const volUnitCarga = obtenerVolumenUnitario(prodCargaMatch, prodCargaMatch?.um ?? 'UND');

  // Slots que pertenecen al SKU activo (Nivel BAJO primero -> Nivel ALTO después)
  const slotsSkuActivo = useMemo(() => {
    if (!skuActivo) return [];
    return stockDisponibleCliente
      .filter((s) => s.codigo === skuActivo)
      .sort((a, b) => {
        const nA = a.nivel === 'BAJO' ? 0 : 1;
        const nB = b.nivel === 'BAJO' ? 0 : 1;
        if (nA !== nB) return nA - nB;
        return a.ubicacion_id.localeCompare(b.ubicacion_id);
      });
  }, [stockDisponibleCliente, skuActivo]);

  const slotSeleccionado =
    slotsSkuActivo.find((s) => s.id === slotId) ?? slotsSkuActivo[0] ?? null;

  const demandaActiva = skusCargados.find((d) => d.codigo === skuActivo) ?? null;
  const pendienteActivo = demandaActiva
    ? Math.max(
        0,
        Number((demandaActiva.cantidadRequerida - (reservadoPorSku.get(demandaActiva.codigo) ?? 0)).toFixed(2))
      )
    : 0;

  const volUnitPicking = slotSeleccionado?.volumen_unitario ?? demandaActiva?.volumenUnitario ?? 0;
  const cantidadPickingNum = parseFloat(cantidadPicking) || 0;
  const volLineaPreview = calcularVolumenTotal(volUnitPicking, cantidadPickingNum);

  const volTotalPedido = useMemo(
    () => Number(items.reduce((acc, i) => acc + i.volumen_total, 0).toFixed(4)),
    [items]
  );

  function handleCambiarCliente(nuevoClienteId: string) {
    setClienteId(nuevoClienteId);
    setSkusCargados([]);
    setSkuActivo('');
    setItems([]);
    setSlotId('');
    setCantidadPicking('');
  }

  function seleccionarSkuParaPicking(codigo: string, demandaOverride?: number) {
    setSkuActivo(codigo);
    setSlotId('');
    const slotsDelSku = stockDisponibleCliente
      .filter((s) => s.codigo === codigo)
      .sort((a, b) => {
        const nA = a.nivel === 'BAJO' ? 0 : 1;
        const nB = b.nivel === 'BAJO' ? 0 : 1;
        if (nA !== nB) return nA - nB;
        return a.ubicacion_id.localeCompare(b.ubicacion_id);
      });
    const primero = slotsDelSku[0];
    if (primero) {
      setSlotId(primero.id);
      const req =
        demandaOverride ??
        (skusCargados.find((d) => d.codigo === codigo)?.cantidadRequerida ?? primero.disponible);
      const yaRes = reservadoPorSku.get(codigo) ?? 0;
      const pend = Math.max(0, Number((req - yaRes).toFixed(2)));
      const sugerida = pend > 0 ? Math.min(pend, primero.disponible) : primero.disponible;
      setCantidadPicking(sugerida > 0 ? String(sugerida) : '');
    } else {
      setCantidadPicking('');
    }
  }

  function handleCargarSkuManual() {
    if (!prodCargaMatch) {
      onNotify('Ingresa un código SKU registrado en Configuración → Productos.', 'error');
      return;
    }
    const cant = parseFloat(cantCargaInput) || 0;
    if (cant <= 0) {
      onNotify('Ingresa una cantidad requerida mayor a 0.', 'error');
      return;
    }

    const vu = obtenerVolumenUnitario(prodCargaMatch, prodCargaMatch.um);
    setSkusCargados((prev) => {
      const idx = prev.findIndex((d) => d.codigo === prodCargaMatch.codigo);
      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = {
          ...copia[idx],
          cantidadRequerida: Number((copia[idx].cantidadRequerida + cant).toFixed(2)),
        };
        return copia;
      }
      return [
        ...prev,
        {
          id: `dem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          codigo: prodCargaMatch.codigo,
          cod_adic: prodCargaMatch.cod_adic,
          descripcion: prodCargaMatch.descripcion,
          um: prodCargaMatch.um,
          cantidadRequerida: cant,
          volumenUnitario: vu,
        },
      ];
    });

    setSkuCargaInput('');
    setCantCargaInput('');
    if (!skuActivo) {
      seleccionarSkuParaPicking(prodCargaMatch.codigo, cant);
    }
  }

  async function handleExportarPlantilla() {
    const sample1 = db.productos[0];
    const sample2 = db.productos[1] ?? sample1;
    await exportarPlantillaExcel(
      'plantilla-pedidos.xlsx',
      ['SKU', 'CANTIDAD', 'UM'],
      [
        [sample1?.codigo ?? 'SKU-001', 20, sample1?.um ?? 'CAJA'],
        [sample2?.codigo ?? 'SKU-002', 10, sample2?.um ?? 'CAJA'],
      ],
      'Pedidos'
    );
    onNotify('Plantilla Excel de Pedidos descargada (no requiere ubicación).');
  }

  function handleImportarExcel(rows: Record<string, string>[]) {
    let cargados = 0;
    let omitidos = 0;
    const mapaNuevos = new Map<string, DemandaSkuPedido>();
    skusCargados.forEach((d) => mapaNuevos.set(d.codigo, { ...d }));

    rows.forEach((row) => {
      const skuRaw = leerCampo(row, ['SKU', 'CODIGO', 'CODIGO_SKU']).toUpperCase();
      const cant = parseFloat(leerCampo(row, ['CANTIDAD', 'QTY', 'UNIDADES', 'CANT'])) || 0;
      const umRaw = leerCampo(row, ['UM', 'UNIDAD_MEDIDA']).toUpperCase();

      const prod = db.productos.find((p) => p.codigo.toUpperCase() === skuRaw);
      if (!prod || cant <= 0) {
        omitidos++;
        return;
      }

      const umFinal = umRaw || prod.um;
      const vu = obtenerVolumenUnitario(prod, umFinal);
      const prev = mapaNuevos.get(prod.codigo);
      if (prev) {
        prev.cantidadRequerida = Number((prev.cantidadRequerida + cant).toFixed(2));
      } else {
        mapaNuevos.set(prod.codigo, {
          id: `dem-${Date.now()}-${cargados}`,
          codigo: prod.codigo,
          cod_adic: prod.cod_adic,
          descripcion: prod.descripcion,
          um: umFinal,
          cantidadRequerida: Number(cant.toFixed(2)),
          volumenUnitario: vu,
        });
      }
      cargados++;
    });

    if (cargados === 0) {
      onNotify('Ninguna fila tenía un SKU válido registrado y cantidad mayor a 0.', 'error');
      return;
    }

    const listaFinal = Array.from(mapaNuevos.values());
    setSkusCargados(listaFinal);
    if (!skuActivo && listaFinal[0]) {
      seleccionarSkuParaPicking(listaFinal[0].codigo, listaFinal[0].cantidadRequerida);
    }
    onNotify(
      omitidos > 0
        ? `${cargados} líneas de SKU cargadas desde Excel (${omitidos} omitidas). Ahora selecciona ubicaciones.`
        : `${cargados} líneas de SKU cargadas desde Excel. Ahora selecciona las ubicaciones para picking.`
    );
  }

  function handleSelectSlot(slot: StockSlotSelectable) {
    setSlotId(slot.id);
    if (pendienteActivo > 0) {
      setCantidadPicking(String(Math.min(pendienteActivo, slot.disponible)));
    } else {
      setCantidadPicking(String(slot.disponible));
    }
  }

  function handleReservarDesdeUbicacion() {
    if (!slotSeleccionado) {
      onNotify('Selecciona una ubicación con stock disponible del SKU activo.', 'error');
      return;
    }
    if (!cantidadPickingNum || cantidadPickingNum <= 0) {
      onNotify('Ingresa una cantidad mayor a 0 para reservar.', 'error');
      return;
    }
    if (cantidadPickingNum > slotSeleccionado.disponible) {
      onNotify(
        `Stock disponible insuficiente en ${slotSeleccionado.ubicacion_id} (Máx: ${slotSeleccionado.disponible}).`,
        'error'
      );
      return;
    }

    const volTot = calcularVolumenTotal(slotSeleccionado.volumen_unitario, cantidadPickingNum);
    const nuevaLista: PedidoLinea[] = [
      ...items,
      {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ubicacion_id: slotSeleccionado.ubicacion_id,
        codigo: slotSeleccionado.codigo,
        cod_adic: slotSeleccionado.cod_adic,
        descripcion: slotSeleccionado.descripcion,
        um: slotSeleccionado.um,
        almacen_estado: slotSeleccionado.almacen_estado,
        cantidad: cantidadPickingNum,
        volumen_unitario: slotSeleccionado.volumen_unitario,
        volumen_total: volTot,
      },
    ];
    setItems(nuevaLista);

    // Calcular si el SKU actual ya completó su requerimiento para avanzar al siguiente SKU pendiente
    const nuevoRes = (reservadoPorSku.get(slotSeleccionado.codigo) ?? 0) + cantidadPickingNum;
    const reqActual = demandaActiva?.cantidadRequerida ?? 0;
    const nuevoPend = Math.max(0, Number((reqActual - nuevoRes).toFixed(2)));
    if (nuevoPend > 0) {
      setCantidadPicking(String(nuevoPend));
    } else {
      const siguiente = skusCargados.find((d) => {
        if (d.codigo === slotSeleccionado.codigo) return false;
        const r = nuevaLista
          .filter((i) => i.codigo === d.codigo)
          .reduce((acc, i) => acc + i.cantidad, 0);
        return d.cantidadRequerida - r > 0;
      });
      if (siguiente) {
        setSkuActivo(siguiente.codigo);
        setSlotId('');
        const r = nuevaLista
          .filter((i) => i.codigo === siguiente.codigo)
          .reduce((acc, i) => acc + i.cantidad, 0);
        setCantidadPicking(String(Math.max(0, Number((siguiente.cantidadRequerida - r).toFixed(2)))));
      } else {
        setCantidadPicking('');
      }
    }
  }

  function handleGuardarPedido() {
    const cli = db.clientes.find((c) => c.id === clienteId);
    if (!cli) {
      onNotify('Selecciona un cliente válido.', 'error');
      return;
    }
    if (fecha < hoy) {
      onNotify('La fecha del pedido no puede ser anterior a hoy.', 'error');
      return;
    }
    if (items.length === 0) {
      onNotify('Reserva al menos una ubicación de picking antes de registrar el pedido.', 'error');
      return;
    }

    onCrearPedido({
      fecha,
      clienteId: cli.id,
      clienteNombre: cli.nombre,
      observaciones: observaciones.trim(),
      items,
    });

    setObservaciones('');
    setSkusCargados([]);
    setSkuActivo('');
    setItems([]);
    setCantidadPicking('');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Pedidos y Reserva de Picking
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            1) Carga los SKUs manualmente o importa Excel sin ubicación · 2) Selecciona las
            ubicaciones activas (Nivel Bajo primero, luego Nivel Alto) para reservar el picking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ExcelImportExportBar
            onExportTemplate={handleExportarPlantilla}
            onImportRows={handleImportarExcel}
            onError={(msg) => onNotify(msg, 'error')}
          />
          <div className="text-right">
            <span className="block text-[11px] font-medium text-slate-500">Próximo pedido</span>
            <span className="font-mono text-sm font-bold text-sky-700">{proximaOrden}</span>
          </div>
        </div>
      </div>

      {/* Constructor de Pedido en 2 pasos */}
      <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="ped-cliente" className="mb-1 block text-xs font-semibold text-slate-700">
              Cliente *
            </label>
            <select
              id="ped-cliente"
              value={clienteId}
              onChange={(e) => handleCambiarCliente(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              {db.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ped-fecha" className="mb-1 block text-xs font-semibold text-slate-700">
              Fecha Requerida *
            </label>
            <input
              id="ped-fecha"
              type="date"
              min={hoy}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label htmlFor="ped-obs" className="mb-1 block text-xs font-semibold text-slate-700">
              Referencia / Observaciones
            </label>
            <input
              id="ped-obs"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej: Prioridad despacho matutino"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {/* PASO 1: CARGAR SKUs SIN UBICACIÓN */}
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs font-bold text-slate-900">
              01. Cargar SKUs Requeridos (sin ubicación)
            </h2>
            <span className="text-[11px] text-slate-500">
              Agrega SKUs manualmente o usa "Importar Excel" arriba; luego haz clic en un SKU para
              elegir sus ubicaciones.
            </span>
          </div>

          <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label htmlFor="ped-carga-sku" className="mb-1 block text-xs font-semibold text-slate-700">
                SKU *
              </label>
              <input
                id="ped-carga-sku"
                list="lista-skus-pedido"
                value={skuCargaInput}
                onChange={(e) => setSkuCargaInput(e.target.value)}
                placeholder="Ej: SKU-001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-slate-900"
              />
              <datalist id="lista-skus-pedido">
                {db.productos.map((p) => (
                  <option key={p.id} value={p.codigo}>
                    {p.cod_adic ? `${p.cod_adic} · ` : ''}
                    {p.descripcion}
                  </option>
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-500">
                Cód. Adic. (auto)
              </label>
              <input
                readOnly
                value={prodCargaMatch?.cod_adic || '—'}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-500">
                Descripción / Vol. Unit. (auto)
              </label>
              <input
                readOnly
                value={
                  prodCargaMatch
                    ? `${prodCargaMatch.descripcion} (${formatearVolumen(volUnitCarga)} m³)`
                    : '—'
                }
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ped-carga-cant" className="mb-1 block text-xs font-semibold text-slate-700">
                Cant. Requerida *
              </label>
              <input
                id="ped-carga-cant"
                type="number"
                step="0.01"
                min="0.01"
                value={cantCargaInput}
                onChange={(e) => setCantCargaInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCargarSkuManual();
                  }
                }}
                placeholder="Ej: 10"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={handleCargarSkuManual}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>Cargar SKU</span>
              </button>
            </div>
          </div>

          {/* Lista de SKUs Cargados */}
          {skusCargados.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">SKU / Cód. Adic.</th>
                    <th className="px-3 py-2 font-semibold">Descripción</th>
                    <th className="px-3 py-2 text-right font-semibold">Requerido</th>
                    <th className="px-3 py-2 text-right font-semibold">Reservado</th>
                    <th className="px-3 py-2 text-right font-semibold">Pendiente</th>
                    <th className="px-3 py-2 text-right font-semibold">Vol. Req.</th>
                    <th className="px-3 py-2 text-center font-semibold">Ubicaciones</th>
                    <th className="px-3 py-2 text-center font-semibold">Quitar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {skusCargados.map((d) => {
                    const res = reservadoPorSku.get(d.codigo) ?? 0;
                    const pend = Math.max(0, Number((d.cantidadRequerida - res).toFixed(2)));
                    const activo = skuActivo === d.codigo;
                    const dispTotalCli = stockDisponibleCliente
                      .filter((s) => s.codigo === d.codigo)
                      .reduce((acc, s) => acc + s.disponible, 0);
                    return (
                      <tr
                        key={d.id}
                        onClick={() => seleccionarSkuParaPicking(d.codigo)}
                        className={`cursor-pointer transition-colors duration-100 ${
                          activo ? 'bg-sky-50/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                          <span className="font-bold text-slate-900">{d.codigo}</span>
                          {d.cod_adic && (
                            <span className="ml-1.5 text-[11px] text-slate-400">{d.cod_adic}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-700">{d.descripcion}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {d.cantidadRequerida} {d.um}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                          {res}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            pend === 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {pend}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-sky-700 whitespace-nowrap">
                          {formatearVolumen(calcularVolumenTotal(d.volumenUnitario, d.cantidadRequerida))}{' '}
                          m³
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              seleccionarSkuParaPicking(d.codigo);
                            }}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                              activo
                                ? 'bg-sky-600 text-white'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {activo
                              ? 'SKU Activo'
                              : dispTotalCli > 0
                                ? 'Elegir ubic.'
                                : 'Sin stock'}
                          </button>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSkusCargados((prev) => prev.filter((x) => x.id !== d.id));
                              if (skuActivo === d.codigo) setSkuActivo('');
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* PASO 2: SELECCIONAR UBICACIONES DEL SKU ACTIVO (NIVEL BAJO PRIMERO -> NIVEL ALTO) */}
        <UbicacionesStockPicker
          db={db}
          slots={stockDisponibleCliente}
          selectedSlotId={slotSeleccionado?.id ?? null}
          onSelectSlot={handleSelectSlot}
          activeSku={skuActivo}
          showCliente={false}
          titulo="02. Seleccionar Ubicaciones del SKU Activo"
          subtitulo="Solo se muestran ubicaciones activas con stock del SKU seleccionado: primero Nivel Bajo y luego Nivel Alto."
        />

        {/* Franja de reserva de ubicación elegida */}
        <div className="grid grid-cols-1 items-end gap-3 border-t border-b border-slate-100 py-4 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Ubicación y SKU Seleccionado
            </label>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              {slotSeleccionado ? (
                <>
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-bold text-sky-700">
                      {slotSeleccionado.ubicacion_id}
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span
                      className={`font-mono text-[11px] font-bold ${
                        slotSeleccionado.nivel === 'BAJO' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {slotSeleccionado.nivel}
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="font-mono font-bold text-slate-900">
                      {slotSeleccionado.codigo}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono tabular-nums font-bold text-slate-900">
                    Disp: {slotSeleccionado.disponible} {slotSeleccionado.um}
                  </span>
                </>
              ) : (
                <span className="text-slate-400">
                  Elige una ubicación de picking para el SKU activo.
                </span>
              )}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="ped-cant" className="mb-1 block text-xs font-semibold text-slate-700">
              Cant. a Reservar *
            </label>
            <input
              id="ped-cant"
              type="number"
              step="0.01"
              min="0.01"
              max={slotSeleccionado?.disponible}
              value={cantidadPicking}
              onChange={(e) => setCantidadPicking(e.target.value)}
              placeholder={slotSeleccionado ? `Máx ${slotSeleccionado.disponible}` : '0'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Volumen Operado (m³ × cant.)
            </label>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs tabular-nums">
              <span className="text-slate-500">
                {formatearVolumen(volUnitPicking)} × {cantidadPickingNum || 0}
              </span>
              <span className="font-bold text-slate-900">
                = {formatearVolumen(volLineaPreview)} m³
              </span>
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={handleReservarDesdeUbicacion}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Reservar Picking</span>
            </button>
          </div>
        </div>

        {/* PASO 3: Tabla de Picking Reservado */}
        <div className="space-y-2">
          <h3 className="font-display text-xs font-bold text-slate-900">
            03. Líneas de Picking Reservadas ({items.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Ubicación</th>
                  <th className="px-4 py-2.5 font-semibold">Código</th>
                  <th className="px-4 py-2.5 font-semibold">Descripción</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Cantidad</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Vol. Unit.</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Vol. Total</th>
                  <th className="px-4 py-2.5 text-center font-semibold">Quitar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                      Aún no hay ubicaciones reservadas para este pedido.
                    </td>
                  </tr>
                ) : (
                  items.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-sky-700">
                        {it.ubicacion_id}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{it.codigo}</td>
                      <td className="px-4 py-2.5 text-slate-700">{it.descripcion}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                        {it.cantidad} {it.um}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                        {formatearVolumen(it.volumen_unitario)} m³
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-sky-700">
                        {formatearVolumen(it.volumen_total)} m³
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-slate-600">
            Volumen total del pedido:{' '}
            <strong className="font-mono tabular-nums text-sky-700">
              {formatearVolumen(volTotalPedido)} m³
            </strong>
          </div>
          <button
            type="button"
            onClick={handleGuardarPedido}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-sky-700 whitespace-nowrap"
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>Registrar Pedido ({proximaOrden})</span>
          </button>
        </div>
      </section>

      {/* Historial de Pedidos */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Órdenes de Pedido Registradas
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('despacho')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900"
          >
            <span>Ir a Despacho</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Orden</th>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Cliente</th>
                <th className="px-4 py-3 text-right font-semibold">Unidades</th>
                <th className="px-4 py-3 text-right font-semibold">Volumen Total</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 text-center font-semibold">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {db.pedidos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No existen pedidos registrados todavía.
                  </td>
                </tr>
              ) : (
                db.pedidos.map((p) => {
                  const totalCant = p.items.reduce((acc, i) => acc + i.cantidad, 0);
                  const totalVol = p.items.reduce((acc, i) => acc + (i.volumen_total || 0), 0);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">{p.orden}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{p.fecha}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{p.cliente_nombre}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {totalCant}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-sky-700">
                        {formatearVolumen(totalVol)} m³
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-semibold ${
                            p.estado === 'DESPACHADO'
                              ? 'text-emerald-700'
                              : p.estado === 'ANULADO'
                                ? 'text-red-600'
                                : 'text-amber-700'
                          }`}
                        >
                          {p.estado === 'DESPACHADO'
                            ? `Despachado (${p.orden_despacho ?? ''})`
                            : p.estado === 'ANULADO'
                              ? 'Anulado'
                              : 'Pendiente de despacho'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {p.estado === 'PENDIENTE' ? (
                          <button
                            type="button"
                            onClick={() => setPedidoAAnular(p.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Anular</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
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
        open={Boolean(pedidoAAnular)}
        title="Anular orden de pedido"
        description="Se liberará el stock reservado en las ubicaciones asignadas. Esta acción no afecta el Kardex."
        confirmLabel="Sí, anular pedido"
        destructive
        onCancel={() => setPedidoAAnular(null)}
        onConfirm={() => {
          if (pedidoAAnular) onAnularPedido(pedidoAAnular);
          setPedidoAAnular(null);
        }}
      />
    </div>
  );
}
