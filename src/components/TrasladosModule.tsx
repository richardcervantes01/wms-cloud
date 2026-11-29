import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { calcularVolumenTotal, formatearVolumen, obtenerVolumenUnitario } from '../lib/volumen';
import {
  compararUbicacionesPorNivel,
  inferirNivelUbicacion,
  obtenerFechaHoy,
} from '../services/wmsStore';
import { UbicacionesStockPicker, type StockSlotSelectable } from './UbicacionesStockPicker';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type { WmsDatabase } from '../types/wms';

export interface TrasladoLineaPayload {
  id: string;
  inventarioId: string;
  clienteId: string;
  clienteNombre: string;
  ubicacionOrigen: string;
  ubicacionDestino: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  almacenEstado: string;
  cantidad: number;
  volumenUnitario: number;
  volumenTotal: number;
}

export interface TrasladoPayload {
  fecha: string;
  observaciones: string;
  lineas: TrasladoLineaPayload[];
}

interface DemandaSkuTraslado {
  id: string;
  codigo: string;
  cod_adic: string;
  descripcion: string;
  um: string;
  cantidadRequerida: number;
  volumenUnitario: number;
  destinoSugerido?: string;
}

interface TrasladosModuleProps {
  db: WmsDatabase;
  onConfirmarTraslado: (payload: TrasladoPayload) => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

export function TrasladosModule({ db, onConfirmarTraslado, onNotify }: TrasladosModuleProps) {
  const hoy = obtenerFechaHoy();
  const proximaOrden = `TRA-${String(db.correlativoTraslado).padStart(6, '0')}`;

  const [clienteFiltro, setClienteFiltro] = useState('TODOS');
  const [fecha, setFecha] = useState(hoy);
  const [observaciones, setObservaciones] = useState('');

  // Paso 1: Cargar SKUs sin ubicación origen (manual o Excel)
  const [skuCargaInput, setSkuCargaInput] = useState('');
  const [cantCargaInput, setCantCargaInput] = useState('');
  const [skusCargados, setSkusCargados] = useState<DemandaSkuTraslado[]>([]);

  // Paso 2: SKU activo + Selección de ubicación origen (Nivel Bajo primero -> Nivel Alto) y Destino
  const [skuActivo, setSkuActivo] = useState('');
  const [slotId, setSlotId] = useState('');
  const [bodegaDestino, setBodegaDestino] = useState('TODAS');
  const [ubicacionDestino, setUbicacionDestino] = useState('');
  const [cantidad, setCantidad] = useState('');

  // Paso 3: Líneas asignadas para confirmar traslado
  const [lineas, setLineas] = useState<TrasladoLineaPayload[]>([]);

  const mapaUbicaciones = useMemo(
    () => new Map(db.ubicaciones.map((u) => [u.id, u])),
    [db.ubicaciones]
  );

  const asignadoEnTraslado = useMemo(() => {
    const mapa = new Map<string, number>();
    lineas.forEach((l) => {
      mapa.set(l.inventarioId, (mapa.get(l.inventarioId) ?? 0) + l.cantidad);
    });
    return mapa;
  }, [lineas]);

  const asignadoPorSku = useMemo(() => {
    const mapa = new Map<string, number>();
    lineas.forEach((l) => {
      mapa.set(l.codigo, Number(((mapa.get(l.codigo) ?? 0) + l.cantidad).toFixed(2)));
    });
    return mapa;
  }, [lineas]);

  const ubicacionesConStockSet = useMemo(
    () => new Set(db.inventario.filter((i) => i.cantidad > 0).map((i) => i.ubicacion_id)),
    [db.inventario]
  );

  // Slots activos disponibles (excluyendo ubicaciones bloqueadas)
  const slotsDisponibles: StockSlotSelectable[] = useMemo(() => {
    return db.inventario
      .filter((inv) => {
        if (inv.cantidad <= 0) return false;
        if (clienteFiltro !== 'TODOS' && inv.cliente_id !== clienteFiltro) return false;
        const ubi = mapaUbicaciones.get(inv.ubicacion_id);
        if (ubi?.bloqueada) return false;
        return true;
      })
      .map((inv) => {
        const yaAsignado = asignadoEnTraslado.get(inv.id) ?? 0;
        const disponible = Math.max(0, Number((inv.cantidad - yaAsignado).toFixed(2)));
        const prod = db.productos.find((p) => p.codigo === inv.codigo);
        const volUnit =
          inv.volumen_unitario > 0 ? inv.volumen_unitario : obtenerVolumenUnitario(prod, inv.um);
        const ubi = mapaUbicaciones.get(inv.ubicacion_id);
        const nivel = ubi ? inferirNivelUbicacion(ubi) : 'BAJO';
        return { ...inv, disponible, volumen_unitario: volUnit, nivel };
      })
      .filter((inv) => inv.disponible > 0);
  }, [db.inventario, db.productos, clienteFiltro, mapaUbicaciones, asignadoEnTraslado]);

  const skuCargaNorm = skuCargaInput.trim().toUpperCase();
  const prodCargaMatch = useMemo(
    () => db.productos.find((p) => p.codigo.toUpperCase() === skuCargaNorm),
    [db.productos, skuCargaNorm]
  );
  const volUnitCarga = obtenerVolumenUnitario(prodCargaMatch, prodCargaMatch?.um ?? 'UND');

  const slotsSkuActivo = useMemo(() => {
    if (!skuActivo) return [];
    return slotsDisponibles
      .filter((s) => s.codigo === skuActivo)
      .sort((a, b) => {
        const nA = a.nivel === 'BAJO' ? 0 : 1;
        const nB = b.nivel === 'BAJO' ? 0 : 1;
        if (nA !== nB) return nA - nB;
        return a.ubicacion_id.localeCompare(b.ubicacion_id);
      });
  }, [slotsDisponibles, skuActivo]);

  const slotActivo = slotsSkuActivo.find((s) => s.id === slotId) ?? slotsSkuActivo[0] ?? null;

  const demandaActiva = skusCargados.find((d) => d.codigo === skuActivo) ?? null;
  const pendienteActivo = demandaActiva
    ? Math.max(
        0,
        Number((demandaActiva.cantidadRequerida - (asignadoPorSku.get(demandaActiva.codigo) ?? 0)).toFixed(2))
      )
    : 0;

  // Destinos activos (NO bloqueados), ordenados Nivel BAJO primero -> Nivel ALTO después
  const destinosFiltrados = useMemo(() => {
    return db.ubicaciones
      .filter(
        (u) =>
          !u.bloqueada &&
          (bodegaDestino === 'TODAS' || u.bodega === bodegaDestino) &&
          u.id !== slotActivo?.ubicacion_id
      )
      .sort(compararUbicacionesPorNivel);
  }, [db.ubicaciones, bodegaDestino, slotActivo]);

  const destinoEfectivo =
    destinosFiltrados.find((u) => u.id === ubicacionDestino)?.id ?? destinosFiltrados[0]?.id ?? '';

  const volUnitActivo = slotActivo?.volumen_unitario ?? demandaActiva?.volumenUnitario ?? 0;
  const cantidadNum = parseFloat(cantidad) || 0;
  const volLineaPreview = calcularVolumenTotal(volUnitActivo, cantidadNum);
  const volTotalTraslado = useMemo(
    () => Number(lineas.reduce((acc, l) => acc + l.volumenTotal, 0).toFixed(4)),
    [lineas]
  );

  const trasladosRecientes = useMemo(
    () => db.kardex.filter((k) => k.tipo_movimiento === 'TRASLADO').slice(0, 15),
    [db.kardex]
  );

  function seleccionarSkuParaTraslado(codigo: string, demandaOverride?: number, destinoSug?: string) {
    setSkuActivo(codigo);
    setSlotId('');
    if (destinoSug) {
      setUbicacionDestino(destinoSug);
    }
    const slotsDelSku = slotsDisponibles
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
      const yaAsig = asignadoPorSku.get(codigo) ?? 0;
      const pend = Math.max(0, Number((req - yaAsig).toFixed(2)));
      const sugerida = pend > 0 ? Math.min(pend, primero.disponible) : primero.disponible;
      setCantidad(sugerida > 0 ? String(sugerida) : '');
    } else {
      setCantidad('');
    }
  }

  function handleCargarSkuManual() {
    if (!prodCargaMatch) {
      onNotify('Ingresa un código SKU registrado en Configuración → Productos.', 'error');
      return;
    }
    const cant = parseFloat(cantCargaInput) || 0;
    if (cant <= 0) {
      onNotify('Ingresa una cantidad a trasladar mayor a 0.', 'error');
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
          id: `demt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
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
      seleccionarSkuParaTraslado(prodCargaMatch.codigo, cant);
    }
  }

  async function handleExportarPlantilla() {
    const sample1 = db.productos[0];
    const sample2 = db.productos[1] ?? sample1;
    const destEjemplo = db.ubicaciones.find((u) => !u.bloqueada)?.id ?? 'B02-01-03';
    await exportarPlantillaExcel(
      'plantilla-traslados.xlsx',
      ['SKU', 'CANTIDAD', 'UBICACION_DESTINO_OPCIONAL'],
      [
        [sample1?.codigo ?? 'SKU-001', 15, destEjemplo],
        [sample2?.codigo ?? 'SKU-002', 10, ''],
      ],
      'Traslados'
    );
    onNotify('Plantilla Excel de Traslados descargada (no requiere ubicación de origen).');
  }

  function handleImportarExcel(rows: Record<string, string>[]) {
    let cargados = 0;
    let omitidos = 0;
    const mapa = new Map<string, DemandaSkuTraslado>();
    skusCargados.forEach((d) => mapa.set(d.codigo, { ...d }));

    rows.forEach((row) => {
      const skuRaw = leerCampo(row, ['SKU', 'CODIGO', 'CODIGO_SKU']).toUpperCase();
      const cant = parseFloat(leerCampo(row, ['CANTIDAD', 'QTY', 'UNIDADES', 'CANT'])) || 0;
      const destRaw = leerCampo(row, [
        'UBICACION_DESTINO_OPCIONAL',
        'UBICACION_DESTINO',
        'DESTINO',
      ]).toUpperCase();

      const prod = db.productos.find((p) => p.codigo.toUpperCase() === skuRaw);
      if (!prod || cant <= 0) {
        omitidos++;
        return;
      }

      const destValida =
        destRaw && db.ubicaciones.some((u) => u.id === destRaw && !u.bloqueada) ? destRaw : undefined;
      const vu = obtenerVolumenUnitario(prod, prod.um);
      const prev = mapa.get(prod.codigo);
      if (prev) {
        prev.cantidadRequerida = Number((prev.cantidadRequerida + cant).toFixed(2));
        if (destValida) prev.destinoSugerido = destValida;
      } else {
        mapa.set(prod.codigo, {
          id: `demt-${Date.now()}-${cargados}`,
          codigo: prod.codigo,
          cod_adic: prod.cod_adic,
          descripcion: prod.descripcion,
          um: prod.um,
          cantidadRequerida: Number(cant.toFixed(2)),
          volumenUnitario: vu,
          destinoSugerido: destValida,
        });
      }
      cargados++;
    });

    if (cargados === 0) {
      onNotify('Ninguna fila tenía un SKU registrado y cantidad mayor a 0.', 'error');
      return;
    }

    const listaFinal = Array.from(mapa.values());
    setSkusCargados(listaFinal);
    if (!skuActivo && listaFinal[0]) {
      seleccionarSkuParaTraslado(
        listaFinal[0].codigo,
        listaFinal[0].cantidadRequerida,
        listaFinal[0].destinoSugerido
      );
    }
    onNotify(
      omitidos > 0
        ? `${cargados} SKUs cargados desde Excel (${omitidos} omitidos). Selecciona ubicaciones de origen.`
        : `${cargados} SKUs cargados desde Excel. Ahora elige sus ubicaciones de origen.`
    );
  }

  function handleSelectSlot(slot: StockSlotSelectable) {
    setSlotId(slot.id);
    if (pendienteActivo > 0) {
      setCantidad(String(Math.min(pendienteActivo, slot.disponible)));
    } else {
      setCantidad(String(slot.disponible));
    }
  }

  function handleAgregarLinea() {
    if (!slotActivo) {
      onNotify('Selecciona una ubicación origen del SKU activo.', 'error');
      return;
    }
    if (!destinoEfectivo || destinoEfectivo === slotActivo.ubicacion_id) {
      onNotify('Selecciona una ubicación destino activa diferente a la de origen.', 'error');
      return;
    }
    if (!cantidadNum || cantidadNum <= 0) {
      onNotify('Ingresa una cantidad válida mayor a 0.', 'error');
      return;
    }
    if (cantidadNum > slotActivo.disponible) {
      onNotify(
        `Cantidad supera el stock disponible en ${slotActivo.ubicacion_id} (Máx: ${slotActivo.disponible}).`,
        'error'
      );
      return;
    }

    const volTot = calcularVolumenTotal(slotActivo.volumen_unitario, cantidadNum);
    const nuevasLineas: TrasladoLineaPayload[] = [
      ...lineas,
      {
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        inventarioId: slotActivo.id,
        clienteId: slotActivo.cliente_id,
        clienteNombre: slotActivo.cliente_nombre,
        ubicacionOrigen: slotActivo.ubicacion_id,
        ubicacionDestino: destinoEfectivo,
        codigo: slotActivo.codigo,
        cod_adic: slotActivo.cod_adic,
        descripcion: slotActivo.descripcion,
        um: slotActivo.um,
        almacenEstado: slotActivo.almacen_estado,
        cantidad: cantidadNum,
        volumenUnitario: slotActivo.volumen_unitario,
        volumenTotal: volTot,
      },
    ];
    setLineas(nuevasLineas);

    const nuevoAsig = (asignadoPorSku.get(slotActivo.codigo) ?? 0) + cantidadNum;
    const reqActual = demandaActiva?.cantidadRequerida ?? 0;
    const nuevoPend = Math.max(0, Number((reqActual - nuevoAsig).toFixed(2)));
    if (nuevoPend > 0) {
      setCantidad(String(nuevoPend));
    } else {
      const siguiente = skusCargados.find((d) => {
        if (d.codigo === slotActivo.codigo) return false;
        const a = nuevasLineas
          .filter((l) => l.codigo === d.codigo)
          .reduce((acc, l) => acc + l.cantidad, 0);
        return d.cantidadRequerida - a > 0;
      });
      if (siguiente) {
        setSkuActivo(siguiente.codigo);
        setSlotId('');
        if (siguiente.destinoSugerido) setUbicacionDestino(siguiente.destinoSugerido);
        const a = nuevasLineas
          .filter((l) => l.codigo === siguiente.codigo)
          .reduce((acc, l) => acc + l.cantidad, 0);
        setCantidad(String(Math.max(0, Number((siguiente.cantidadRequerida - a).toFixed(2)))));
      } else {
        setCantidad('');
      }
    }
  }

  function handleConfirmarOrden() {
    if (fecha < hoy) {
      onNotify('La fecha de traslado no puede ser anterior al día de hoy.', 'error');
      return;
    }
    if (lineas.length === 0) {
      onNotify('Asigna al menos una línea de traslado antes de confirmar.', 'error');
      return;
    }

    onConfirmarTraslado({
      fecha,
      observaciones: observaciones.trim(),
      lineas,
    });

    setSkusCargados([]);
    setSkuActivo('');
    setLineas([]);
    setCantidad('');
    setObservaciones('');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Traslados Internos entre Ubicaciones
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            1) Carga los SKUs o importa Excel sin ubicación origen · 2) Elige las ubicaciones del
            SKU activo (Nivel Bajo primero, luego Nivel Alto) y define su destino.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ExcelImportExportBar
            onExportTemplate={handleExportarPlantilla}
            onImportRows={handleImportarExcel}
            onError={(msg) => onNotify(msg, 'error')}
          />
          <div className="text-right">
            <span className="block text-[11px] font-medium text-slate-500">Próximo traslado</span>
            <span className="font-mono text-sm font-bold text-sky-700">{proximaOrden}</span>
          </div>
        </div>
      </div>

      {/* Constructor de Traslado (mismo flujo en 2 pasos que Pedidos) */}
      <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="tra-cliente" className="mb-1 block text-xs font-semibold text-slate-700">
              Filtrar por Cliente
            </label>
            <select
              id="tra-cliente"
              value={clienteFiltro}
              onChange={(e) => {
                setClienteFiltro(e.target.value);
                setSlotId('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              <option value="TODOS">Todos los clientes del almacén</option>
              {db.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="tra-fecha" className="mb-1 block text-xs font-semibold text-slate-700">
              Fecha de Traslado *
            </label>
            <input
              id="tra-fecha"
              type="date"
              min={hoy}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label htmlFor="tra-obs" className="mb-1 block text-xs font-semibold text-slate-700">
              Motivo / Observaciones
            </label>
            <input
              id="tra-obs"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej: Reabastecimiento a nivel bajo"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {/* PASO 1: CARGAR SKUs SIN UBICACIÓN ORIGEN */}
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs font-bold text-slate-900">
              01. Cargar SKUs a Trasladar (sin ubicación origen)
            </h2>
            <span className="text-[11px] text-slate-500">
              Carga los SKUs manualmente o desde Excel y luego haz clic en cada SKU para elegir su
              ubicación origen.
            </span>
          </div>

          <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label htmlFor="tra-carga-sku" className="mb-1 block text-xs font-semibold text-slate-700">
                SKU *
              </label>
              <input
                id="tra-carga-sku"
                list="lista-skus-traslado"
                value={skuCargaInput}
                onChange={(e) => setSkuCargaInput(e.target.value)}
                placeholder="Ej: SKU-001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-slate-900"
              />
              <datalist id="lista-skus-traslado">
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
              <label htmlFor="tra-carga-cant" className="mb-1 block text-xs font-semibold text-slate-700">
                Cant. a Mover *
              </label>
              <input
                id="tra-carga-cant"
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

          {skusCargados.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">SKU / Cód. Adic.</th>
                    <th className="px-3 py-2 font-semibold">Descripción</th>
                    <th className="px-3 py-2 text-right font-semibold">Requerido</th>
                    <th className="px-3 py-2 text-right font-semibold">Asignado</th>
                    <th className="px-3 py-2 text-right font-semibold">Pendiente</th>
                    <th className="px-3 py-2 font-semibold">Destino Sug.</th>
                    <th className="px-3 py-2 text-center font-semibold">Ubicaciones</th>
                    <th className="px-3 py-2 text-center font-semibold">Quitar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {skusCargados.map((d) => {
                    const asig = asignadoPorSku.get(d.codigo) ?? 0;
                    const pend = Math.max(0, Number((d.cantidadRequerida - asig).toFixed(2)));
                    const activo = skuActivo === d.codigo;
                    return (
                      <tr
                        key={d.id}
                        onClick={() =>
                          seleccionarSkuParaTraslado(d.codigo, undefined, d.destinoSugerido)
                        }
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
                          {asig}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            pend === 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {pend}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {d.destinoSugerido || '—'}
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              seleccionarSkuParaTraslado(d.codigo, undefined, d.destinoSugerido);
                            }}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                              activo
                                ? 'bg-sky-600 text-white'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {activo ? 'SKU Activo' : 'Elegir ubic.'}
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

        {/* PASO 2: SOLO UBICACIONES DEL SKU ACTIVO (NIVEL BAJO PRIMERO -> NIVEL ALTO) */}
        <UbicacionesStockPicker
          db={db}
          slots={slotsDisponibles}
          selectedSlotId={slotActivo?.id ?? null}
          onSelectSlot={handleSelectSlot}
          activeSku={skuActivo}
          showCliente={true}
          titulo="02. Seleccionar Ubicaciones Origen del SKU Activo"
          subtitulo="Solo se muestran ubicaciones activas con stock del SKU seleccionado: primero Nivel Bajo y luego Nivel Alto."
        />

        {/* Franja de Destino, Cantidad y Volumen Operado */}
        <div className="grid grid-cols-1 items-end gap-3 border-t border-b border-slate-100 py-4 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Origen Seleccionado
            </label>
            <div className="truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              {slotActivo ? (
                <>
                  <span className="font-mono font-bold text-slate-900">
                    {slotActivo.ubicacion_id}
                  </span>
                  <span className="mx-1 text-slate-300">·</span>
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      slotActivo.nivel === 'BAJO' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {slotActivo.nivel}
                  </span>
                  <span className="ml-1 text-slate-500">
                    ({slotActivo.disponible} {slotActivo.um})
                  </span>
                </>
              ) : (
                <span className="text-slate-400">Sin origen</span>
              )}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="tra-bod-dest" className="mb-1 block text-xs font-semibold text-slate-700">
              Bodega Destino
            </label>
            <select
              id="tra-bod-dest"
              value={bodegaDestino}
              onChange={(e) => setBodegaDestino(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-slate-900"
            >
              <option value="TODAS">Todas</option>
              {db.bodegas.map((b) => (
                <option key={b.codigo} value={b.codigo}>
                  {b.codigo} ({b.tipo})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="tra-destino" className="mb-1 block text-xs font-semibold text-slate-700">
              Ubicación Destino *
            </label>
            <select
              id="tra-destino"
              value={destinoEfectivo}
              onChange={(e) => setUbicacionDestino(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold outline-none focus:border-slate-900"
            >
              {destinosFiltrados.length === 0 ? (
                <option value="">Sin destino activo</option>
              ) : (
                destinosFiltrados.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id} · {u.nivel} {ubicacionesConStockSet.has(u.id) ? '(Con stock)' : '(Libre)'}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="sm:col-span-1">
            <label htmlFor="tra-cant" className="mb-1 block text-xs font-semibold text-slate-700">
              Cant. *
            </label>
            <input
              id="tra-cant"
              type="number"
              step="0.01"
              min="0.01"
              max={slotActivo?.disponible}
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              placeholder={slotActivo ? `${slotActivo.disponible}` : '0'}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Volumen Operado
            </label>
            <div className="truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs tabular-nums font-bold text-slate-900">
              {formatearVolumen(volLineaPreview)} m³
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={handleAgregarLinea}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Reservar Traslado</span>
            </button>
          </div>
        </div>

        {/* PASO 3: Tabla de líneas reservadas para traslado */}
        <div className="space-y-2">
          <h3 className="font-display text-xs font-bold text-slate-900">
            03. Líneas Asignadas para Traslado ({lineas.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Origen → Destino</th>
                  <th className="px-4 py-2.5 font-semibold">Cliente</th>
                  <th className="px-4 py-2.5 font-semibold">SKU / Descripción</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Cantidad</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Vol. Unit.</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Vol. Total</th>
                  <th className="px-4 py-2.5 text-center font-semibold">Quitar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lineas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                      Aún no hay líneas reservadas para este traslado.
                    </td>
                  </tr>
                ) : (
                  lineas.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                        <span className="font-semibold text-slate-700">{l.ubicacionOrigen}</span>
                        <ArrowRight className="mx-1.5 inline h-3.5 w-3.5 text-slate-400" />
                        <span className="font-bold text-sky-700">{l.ubicacionDestino}</span>
                      </td>
                      <td className="max-w-[150px] truncate px-4 py-2.5 text-slate-700">
                        {l.clienteNombre}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono font-bold text-slate-900">{l.codigo}</span>{' '}
                        <span className="text-slate-400">·</span> {l.descripcion}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                        {l.cantidad} {l.um}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                        {formatearVolumen(l.volumenUnitario)} m³
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-sky-700">
                        {formatearVolumen(l.volumenTotal)} m³
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setLineas((prev) => prev.filter((x) => x.id !== l.id))}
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
            Volumen total a trasladar:{' '}
            <strong className="font-mono tabular-nums text-sky-700">
              {formatearVolumen(volTotalTraslado)} m³
            </strong>
          </div>

          <button
            type="button"
            onClick={handleConfirmarOrden}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-sky-700 whitespace-nowrap"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Confirmar Traslado ({proximaOrden})</span>
          </button>
        </div>
      </section>

      {/* Historial de Traslados */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Traslados Internos Recientes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Orden</th>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Cliente</th>
                <th className="px-4 py-3 font-semibold">Origen → Destino</th>
                <th className="px-4 py-3 font-semibold">SKU / Descripción</th>
                <th className="px-4 py-3 text-right font-semibold">Cantidad</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Unit.</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trasladosRecientes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Aún no se registran traslados internos entre ubicaciones.
                  </td>
                </tr>
              ) : (
                trasladosRecientes.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{t.orden}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{t.fecha}</td>
                    <td className="px-4 py-3 text-slate-700">{t.cliente_nombre}</td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <span className="text-slate-600">{t.ubicacion_origen || '—'}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-bold text-sky-700">{t.ubicacion_id}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-bold text-slate-900">{t.codigo}</span>{' '}
                      <span className="text-slate-400">·</span> {t.descripcion}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {t.cantidad} {t.um}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                      {formatearVolumen(t.volumen_unitario)} m³
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-sky-700">
                      {formatearVolumen(t.volumen_total)} m³
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
