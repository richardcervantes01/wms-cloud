import { useMemo, useState } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { calcularVolumenTotal, formatearVolumen, obtenerVolumenUnitario } from '../lib/volumen';
import {
  compararUbicacionesPorNivel,
  inferirNivelUbicacion,
  obtenerFechaHoy,
} from '../services/wmsStore';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type { WmsDatabase } from '../types/wms';

export interface RecepcionPayload {
  guia: string;
  fecha: string;
  clienteId: string;
  clienteNombre: string;
  transporte: string;
  almacen: string;
  observaciones: string;
  lineas: Array<{
    codigo: string;
    cod_adic: string;
    descripcion: string;
    ubicacion_id: string;
    um: string;
    cantidad: number;
    volumen_unitario: number;
    volumen_total: number;
  }>;
}

interface RecepcionModuleProps {
  db: WmsDatabase;
  onConfirmarRecepcion: (payload: RecepcionPayload) => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

const UMS_VALIDAS = new Set(['UND', 'CAJA', 'PAQ', 'KG', 'LT']);

export function RecepcionModule({ db, onConfirmarRecepcion, onNotify }: RecepcionModuleProps) {
  const hoy = obtenerFechaHoy();
  const proximaOrden = `REC-${String(db.correlativoRecepcion).padStart(6, '0')}`;

  const [guia, setGuia] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [clienteId, setClienteId] = useState(db.clientes[0]?.id ?? '');
  const [transporte, setTransporte] = useState(
    db.transportes[0] ? `${db.transportes[0].placa} (${db.transportes[0].tipo})` : ''
  );
  const [almacen, setAlmacen] = useState(db.almacenes[0]?.nombre ?? 'Disponible');
  const [observaciones, setObservaciones] = useState('');

  // Entrada por SKU con autocompletado automático de Cód. Adic., Descripción y Volumen
  const [skuInput, setSkuInput] = useState(db.productos[0]?.codigo ?? '');
  const [filtroBodega, setFiltroBodega] = useState('TODAS');
  const [um, setUm] = useState<string>(db.productos[0]?.um ?? 'CAJA');
  const [cantidad, setCantidad] = useState('');

  const [lineas, setLineas] = useState<RecepcionPayload['lineas']>([]);

  const ubicacionesActivas = useMemo(() => {
    return db.ubicaciones
      .filter((u) => !u.bloqueada)
      .sort(compararUbicacionesPorNivel);
  }, [db.ubicaciones]);

  const ubicacionesFiltradas = useMemo(() => {
    return ubicacionesActivas.filter(
      (u) => filtroBodega === 'TODAS' || u.bodega === filtroBodega
    );
  }, [ubicacionesActivas, filtroBodega]);

  const [ubicacionId, setUbicacionId] = useState(() => ubicacionesActivas[0]?.id ?? '');

  const skuNormalizado = skuInput.trim().toUpperCase();
  const productoMatch = useMemo(
    () => db.productos.find((p) => p.codigo.toUpperCase() === skuNormalizado),
    [db.productos, skuNormalizado]
  );

  const volumenUnitario = obtenerVolumenUnitario(productoMatch, um);
  const cantidadNum = parseFloat(cantidad) || 0;
  const volumenLineaPreview = calcularVolumenTotal(volumenUnitario, cantidadNum);

  const volumenTotalDocumento = useMemo(
    () => Number(lineas.reduce((acc, l) => acc + l.volumen_total, 0).toFixed(4)),
    [lineas]
  );

  function handleSkuChange(valor: string) {
    setSkuInput(valor);
    const limpio = valor.trim().toUpperCase();
    const encontrado = db.productos.find((p) => p.codigo.toUpperCase() === limpio);
    if (encontrado) {
      setUm(encontrado.um);
    }
  }

  function handleAgregarLinea() {
    if (!productoMatch) {
      onNotify(
        'El SKU ingresado no existe en el maestro. Créalo primero en Configuración → Productos.',
        'error'
      );
      return;
    }
    const ubiActiva =
      ubicacionesFiltradas.find((u) => u.id === ubicacionId)?.id ?? ubicacionesFiltradas[0]?.id ?? '';
    if (!ubiActiva) {
      onNotify('No hay ubicaciones activas (desbloqueadas) disponibles para asignar.', 'error');
      return;
    }
    if (!cantidadNum || cantidadNum <= 0) {
      onNotify('Ingresa una cantidad válida mayor a 0.', 'error');
      return;
    }

    const volUnit = obtenerVolumenUnitario(productoMatch, um);
    const volTot = calcularVolumenTotal(volUnit, cantidadNum);

    setLineas((prev) => [
      ...prev,
      {
        codigo: productoMatch.codigo,
        cod_adic: productoMatch.cod_adic,
        descripcion: productoMatch.descripcion,
        ubicacion_id: ubiActiva,
        um,
        cantidad: cantidadNum,
        volumen_unitario: volUnit,
        volumen_total: volTot,
      },
    ]);
    setCantidad('');
  }

  async function handleExportarPlantilla() {
    const p1 = db.productos[0];
    const p2 = db.productos[1] ?? p1;
    const u1 = ubicacionesActivas[0]?.id ?? 'B01-01-01-01';
    const u2 = ubicacionesActivas[1]?.id ?? u1;

    await exportarPlantillaExcel(
      'plantilla-recepcion.xlsx',
      ['SKU', 'UBICACION', 'CANTIDAD', 'UM'],
      [
        [p1?.codigo ?? 'SKU-001', u1, 10, p1?.um ?? 'CAJA'],
        [p2?.codigo ?? 'SKU-002', u2, 25, p2?.um ?? 'UND'],
      ],
      'Recepcion'
    );
    onNotify('Plantilla Excel de recepción descargada.', 'info');
  }

  function handleImportarExcel(rows: Record<string, string>[]) {
    const prodPorCodigo = new Map(db.productos.map((p) => [p.codigo.toUpperCase(), p]));
    const ubiPorId = new Map(db.ubicaciones.map((u) => [u.id.toUpperCase(), u]));

    const nuevas: RecepcionPayload['lineas'] = [];
    let omitidasSku = 0;
    let omitidasUbi = 0;
    let omitidasBloq = 0;
    let omitidasCant = 0;

    rows.forEach((row) => {
      const skuRaw = leerCampo(row, ['SKU', 'CODIGO', 'COD_SKU', 'PRODUCTO']).toUpperCase();
      const ubiRaw = leerCampo(row, ['UBICACION', 'UBICACION_ID', 'UBICACION_DESTINO', 'POSICION']).toUpperCase();
      const cantRaw = parseFloat(leerCampo(row, ['CANTIDAD', 'QTY', 'UNIDADES', 'CAJAS']).replace(',', '.'));
      const umRaw = leerCampo(row, ['UM', 'UNIDAD_MEDIDA', 'UNIDAD']).toUpperCase();

      const prod = prodPorCodigo.get(skuRaw);
      if (!prod) {
        omitidasSku++;
        return;
      }
      const ubi = ubiPorId.get(ubiRaw);
      if (!ubi) {
        omitidasUbi++;
        return;
      }
      if (ubi.bloqueada) {
        omitidasBloq++;
        return;
      }
      if (!cantRaw || Number.isNaN(cantRaw) || cantRaw <= 0) {
        omitidasCant++;
        return;
      }

      const umFinal = UMS_VALIDAS.has(umRaw) ? umRaw : prod.um;
      const volUnit = obtenerVolumenUnitario(prod, umFinal);
      const volTot = calcularVolumenTotal(volUnit, cantRaw);

      nuevas.push({
        codigo: prod.codigo,
        cod_adic: prod.cod_adic,
        descripcion: prod.descripcion,
        ubicacion_id: ubi.id,
        um: umFinal,
        cantidad: Number(cantRaw.toFixed(2)),
        volumen_unitario: volUnit,
        volumen_total: volTot,
      });
    });

    if (nuevas.length === 0) {
      onNotify(
        'No se cargó ninguna línea. Verifica que los SKUs existan, las ubicaciones estén activas y la cantidad sea mayor a 0.',
        'error'
      );
      return;
    }

    setLineas((prev) => [...prev, ...nuevas]);
    const totalOmitidas = omitidasSku + omitidasUbi + omitidasBloq + omitidasCant;
    if (totalOmitidas > 0) {
      const detalles: string[] = [];
      if (omitidasSku > 0) detalles.push(`${omitidasSku} SKU no creado`);
      if (omitidasUbi > 0) detalles.push(`${omitidasUbi} ubicación inválida`);
      if (omitidasBloq > 0) detalles.push(`${omitidasBloq} ubicación bloqueada`);
      if (omitidasCant > 0) detalles.push(`${omitidasCant} cantidad inválida`);
      onNotify(
        `${nuevas.length} líneas importadas. Omitidas: ${detalles.join(', ')}.`,
        'info'
      );
    } else {
      onNotify(`${nuevas.length} líneas de recepción importadas desde Excel.`);
    }
  }

  function handleQuitarLinea(index: number) {
    setLineas((prev) => prev.filter((_, i) => i !== index));
  }

  function handleConfirmar() {
    const guiaLimpia = guia.trim();
    if (!guiaLimpia) {
      onNotify('Ingresa el número de Guía de Remisión en "Registros".', 'error');
      return;
    }
    if (fecha < hoy) {
      onNotify('No se permite registrar recepciones con fecha anterior a hoy.', 'error');
      return;
    }
    const cli = db.clientes.find((c) => c.id === clienteId);
    if (!cli) {
      onNotify('Selecciona el cliente propietario de la mercadería.', 'error');
      return;
    }
    if (lineas.length === 0) {
      onNotify('Agrega al menos una línea de producto en el detalle.', 'error');
      return;
    }

    onConfirmarRecepcion({
      guia: guiaLimpia,
      fecha,
      clienteId: cli.id,
      clienteNombre: cli.nombre,
      transporte,
      almacen,
      observaciones: observaciones.trim(),
      lineas,
    });

    setGuia('');
    setObservaciones('');
    setLineas([]);
  }

  const totalBloqueadas = db.ubicaciones.filter((u) => u.bloqueada).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Recepción de Mercadería
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Carga SKUs manualmente o mediante Excel: el sistema completa Cód. Adic., Descripción y Volumen (m³ × cantidad).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ExcelImportExportBar
            onExportTemplate={handleExportarPlantilla}
            onImportRows={handleImportarExcel}
            onError={(msg) => onNotify(msg, 'error')}
          />
          <div className="text-right">
            <span className="block text-[11px] font-medium text-slate-500">Correlativo asignado</span>
            <span className="font-mono text-sm font-bold text-sky-700">{proximaOrden}</span>
          </div>
        </div>
      </div>

      {/* Encabezado de Recepción */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-display border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">
          Datos del Documento de Ingreso
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="rec-guia" className="mb-1 block text-xs font-semibold text-slate-700">
              Registros (N° Guía) *
            </label>
            <input
              id="rec-guia"
              value={guia}
              onChange={(e) => setGuia(e.target.value)}
              placeholder="Ej: T001-0004521"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label htmlFor="rec-fecha" className="mb-1 block text-xs font-semibold text-slate-700">
              Fecha de Recepción *
            </label>
            <input
              id="rec-fecha"
              type="date"
              min={hoy}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label htmlFor="rec-cliente" className="mb-1 block text-xs font-semibold text-slate-700">
              Cliente Propietario *
            </label>
            <select
              id="rec-cliente"
              value={clienteId}
              onChange={(e) => setClienteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              {db.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.ruc ? `(${c.ruc})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rec-transporte" className="mb-1 block text-xs font-semibold text-slate-700">
              Transporte (Unidad) *
            </label>
            <select
              id="rec-transporte"
              value={transporte}
              onChange={(e) => setTransporte(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              {db.transportes.map((t) => {
                const label = `${t.placa} (${t.tipo})`;
                return (
                  <option key={t.id} value={label}>
                    {t.placa} — {t.tipo}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label htmlFor="rec-almacen" className="mb-1 block text-xs font-semibold text-slate-700">
              Estado de Almacén *
            </label>
            <select
              id="rec-almacen"
              value={almacen}
              onChange={(e) => setAlmacen(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
            >
              {db.almacenes.map((a) => (
                <option key={a.id} value={a.nombre}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rec-obs" className="mb-1 block text-xs font-semibold text-slate-700">
              Observaciones
            </label>
            <input
              id="rec-obs"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej: Precinto intacto, paletizado conforme"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>
        </div>
      </section>

      {/* Detalle de Productos con Autocompletado por SKU */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Detalle de Mercadería y Ubicación Destino
          </h2>
          {totalBloqueadas > 0 && (
            <span className="text-[11px] font-medium text-amber-700">
              {totalBloqueadas} ubicaciones bloqueadas excluidas del ingreso
            </span>
          )}
        </div>

        {/* Fila 1: Código SKU -> Autocompleta Cód. Adic., Descripción y Volumen Unitario */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label htmlFor="det-sku" className="mb-1 block text-xs font-semibold text-slate-700">
              SKU (Código registrado) *
            </label>
            <input
              id="det-sku"
              list="lista-skus-recepcion"
              value={skuInput}
              onChange={(e) => handleSkuChange(e.target.value)}
              placeholder="Ej: SKU-001"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-slate-900"
            />
            <datalist id="lista-skus-recepcion">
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
              value={productoMatch ? productoMatch.cod_adic || '—' : '—'}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Descripción (auto)
            </label>
            <input
              readOnly
              value={
                productoMatch
                  ? productoMatch.descripcion
                  : skuNormalizado
                    ? 'SKU no registrado en maestro'
                    : 'Ingresa un SKU creado'
              }
              className={`w-full rounded-lg border px-3 py-2 text-sm ${
                productoMatch
                  ? 'border-slate-200 bg-slate-50 text-slate-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Volumen Unit. (auto)
            </label>
            <input
              readOnly
              value={`${formatearVolumen(volumenUnitario)} m³ / ${um}`}
              className="w-full rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 font-mono text-sm font-semibold text-sky-900"
            />
          </div>
        </div>

        {/* Fila 2: Bodega, Ubicación (Nivel BAJO -> ALTO), UM, Cantidad, Volumen Operado y Añadir */}
        <div className="grid grid-cols-1 items-end gap-3 border-b border-slate-100 pb-5 sm:grid-cols-12">
          <div className="sm:col-span-2">
            <label htmlFor="det-bod" className="mb-1 block text-xs font-semibold text-slate-700">
              Bodega
            </label>
            <select
              id="det-bod"
              value={filtroBodega}
              onChange={(e) => {
                const bod = e.target.value;
                setFiltroBodega(bod);
                const primera = ubicacionesActivas.find((u) => bod === 'TODAS' || u.bodega === bod);
                setUbicacionId(primera?.id ?? '');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm outline-none focus:border-slate-900"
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
            <label htmlFor="det-ubi" className="mb-1 block text-xs font-semibold text-slate-700">
              Ubicación (Bajo → Alto) *
            </label>
            <select
              id="det-ubi"
              value={ubicacionId}
              onChange={(e) => setUbicacionId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-semibold outline-none focus:border-slate-900"
            >
              {ubicacionesFiltradas.length === 0 ? (
                <option value="">Sin ubicaciones activas</option>
              ) : (
                ubicacionesFiltradas.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id} ({inferirNivelUbicacion(u)})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="sm:col-span-1">
            <label htmlFor="det-um" className="mb-1 block text-xs font-semibold text-slate-700">
              UM
            </label>
            <select
              id="det-um"
              value={um}
              onChange={(e) => setUm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm outline-none focus:border-slate-900"
            >
              <option value="UND">UND</option>
              <option value="CAJA">CAJA</option>
              <option value="PAQ">PAQ</option>
              <option value="KG">KG</option>
              <option value="LT">LT</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="det-cant" className="mb-1 block text-xs font-semibold text-slate-700">
              Cantidad *
            </label>
            <input
              id="det-cant"
              type="number"
              step="0.01"
              min="0.01"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              placeholder="Ej: 10"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-slate-900"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-500">
              Volumen Operado (m³ × cant.)
            </label>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs tabular-nums">
              <span className="text-slate-500">
                {formatearVolumen(volumenUnitario)} × {cantidadNum || 0}
              </span>
              <span className="font-bold text-slate-900">
                = {formatearVolumen(volumenLineaPreview)} m³
              </span>
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={handleAgregarLinea}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Añadir línea</span>
            </button>
          </div>
        </div>

        {/* Tabla de Líneas */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Código</th>
                <th className="px-4 py-2.5 font-semibold">Cód. Adic.</th>
                <th className="px-4 py-2.5 font-semibold">Descripción</th>
                <th className="px-4 py-2.5 font-semibold">Ubicación</th>
                <th className="px-4 py-2.5 text-right font-semibold">Cantidad</th>
                <th className="px-4 py-2.5 text-right font-semibold">Vol. Unit.</th>
                <th className="px-4 py-2.5 text-right font-semibold">Vol. Total</th>
                <th className="px-4 py-2.5 text-center font-semibold">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lineas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Agrega productos manualmente o importa un archivo Excel para conformar la orden de recepción.
                  </td>
                </tr>
              ) : (
                lineas.map((l, idx) => (
                  <tr key={`${l.codigo}-${l.ubicacion_id}-${idx}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{l.codigo}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{l.cod_adic || '—'}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{l.descripcion}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-sky-700">
                      {l.ubicacion_id}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700">
                      +{l.cantidad} {l.um}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {formatearVolumen(l.volumen_unitario)} m³
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatearVolumen(l.volumen_total)} m³
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleQuitarLinea(idx)}
                        aria-label="Quitar línea"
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span>
              Líneas: <strong className="font-mono text-slate-900">{lineas.length}</strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              Volumen total recepción:{' '}
              <strong className="font-mono tabular-nums text-sky-700">
                {formatearVolumen(volumenTotalDocumento)} m³
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={handleConfirmar}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-emerald-700 whitespace-nowrap"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Confirmar Ingreso al Almacén</span>
          </button>
        </div>
      </section>
    </div>
  );
}
