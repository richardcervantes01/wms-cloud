import { useState } from 'react';
import { CheckCircle2, ClipboardList, Truck } from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { formatearVolumen } from '../lib/volumen';
import { obtenerFechaHoy } from '../services/wmsStore';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type { ModuloActivo, WmsDatabase } from '../types/wms';

export interface DespachoPayload {
  pedidoId: string;
  guiaDespacho: string;
  fechaDespacho: string;
  transporte: string;
  observaciones: string;
}

interface DespachoModuleProps {
  db: WmsDatabase;
  onConfirmarDespacho: (payload: DespachoPayload) => void;
  onConfirmarDespachoMasivo: (payloads: DespachoPayload[]) => void;
  onNavigate: (modulo: ModuloActivo) => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

export function DespachoModule({
  db,
  onConfirmarDespacho,
  onConfirmarDespachoMasivo,
  onNavigate,
  onNotify,
}: DespachoModuleProps) {
  const hoy = obtenerFechaHoy();
  const pendientes = db.pedidos.filter((p) => p.estado === 'PENDIENTE');
  const despachados = db.pedidos.filter((p) => p.estado === 'DESPACHADO');

  const defaultTransporte = db.transportes[0]
    ? `${db.transportes[0].placa} (${db.transportes[0].tipo})`
    : '';

  const [pedidoSeleccionadoId, setPedidoSeleccionadoId] = useState(pendientes[0]?.id ?? '');
  const [guiaDespacho, setGuiaDespacho] = useState('');
  const [fechaDespacho, setFechaDespacho] = useState(hoy);
  const [transporte, setTransporte] = useState(defaultTransporte);
  const [observaciones, setObservaciones] = useState('');

  const pedidoActivo =
    pendientes.find((p) => p.id === pedidoSeleccionadoId) ?? pendientes[0] ?? null;

  const proximaOrdenDespacho = `DES-${String(db.correlativoDespacho).padStart(6, '0')}`;
  const volumenPedidoActivo = pedidoActivo
    ? pedidoActivo.items.reduce((acc, it) => acc + (it.volumen_total || 0), 0)
    : 0;

  async function handleExportarPlantilla() {
    const sampleRows =
      pendientes.length > 0
        ? pendientes.slice(0, 5).map((p, idx) => [
            p.orden,
            `G001-${String(1850 + idx).padStart(7, '0')}`,
            hoy,
            defaultTransporte || 'ABC-123 (Furgón)',
            `Despacho programado ${p.orden}`,
          ])
        : [
            [
              'PED-000001',
              'G001-0001850',
              hoy,
              defaultTransporte || 'ABC-123 (Furgón)',
              'Salida puerta 1',
            ],
          ];

    await exportarPlantillaExcel(
      'plantilla-despacho.xlsx',
      ['PEDIDO', 'GUIA_DESPACHO', 'FECHA_SALIDA', 'TRANSPORTE', 'OBSERVACIONES'],
      sampleRows,
      'Despacho'
    );
    onNotify('Plantilla Excel de despacho descargada.', 'info');
  }

  function handleImportarExcel(rows: Record<string, string>[]) {
    if (pendientes.length === 0) {
      onNotify('No existen pedidos pendientes para despachar desde Excel.', 'error');
      return;
    }

    const pendientesPorOrden = new Map(pendientes.map((p) => [p.orden.toUpperCase(), p]));
    const payloads: DespachoPayload[] = [];
    const pedidosProcesados = new Set<string>();
    let omitidosNoExiste = 0;
    let omitidosGuia = 0;

    // Si es una sola fila sin guía pero coincide con un pedido pendiente, precargamos el formulario
    if (rows.length === 1) {
      const orden0 = leerCampo(rows[0], ['PEDIDO', 'ORDEN', 'ORDEN_PEDIDO']).toUpperCase();
      const guia0 = leerCampo(rows[0], ['GUIA_DESPACHO', 'GUIA', 'NRO_GUIA']);
      const fecha0 = leerCampo(rows[0], ['FECHA_SALIDA', 'FECHA', 'FECHA_DESPACHO']);
      const trans0 = leerCampo(rows[0], ['TRANSPORTE', 'UNIDAD', 'PLACA']);
      const obs0 = leerCampo(rows[0], ['OBSERVACIONES', 'OBS', 'NOTA']);
      const match = pendientesPorOrden.get(orden0);
      if (match && !guia0) {
        setPedidoSeleccionadoId(match.id);
        if (fecha0 && fecha0 >= hoy) setFechaDespacho(fecha0);
        if (trans0) {
          const transMatch = db.transportes.find(
            (t) =>
              trans0.toUpperCase().includes(t.placa.toUpperCase()) ||
              `${t.placa} (${t.tipo})`.toUpperCase() === trans0.toUpperCase()
          );
          if (transMatch) setTransporte(`${transMatch.placa} (${transMatch.tipo})`);
        }
        if (obs0) setObservaciones(obs0);
        onNotify(`Pedido ${match.orden} cargado en mesa de despacho. Ingresa la guía para confirmar.`, 'info');
        return;
      }
    }

    rows.forEach((row) => {
      const ordenRaw = leerCampo(row, ['PEDIDO', 'ORDEN', 'ORDEN_PEDIDO']).toUpperCase();
      const guiaRaw = leerCampo(row, ['GUIA_DESPACHO', 'GUIA', 'NRO_GUIA']);
      const fechaRaw = leerCampo(row, ['FECHA_SALIDA', 'FECHA', 'FECHA_DESPACHO']);
      const transRaw = leerCampo(row, ['TRANSPORTE', 'UNIDAD', 'PLACA']);
      const obsRaw = leerCampo(row, ['OBSERVACIONES', 'OBS', 'NOTA']);

      const ped = pendientesPorOrden.get(ordenRaw);
      if (!ped || pedidosProcesados.has(ped.id)) {
        omitidosNoExiste++;
        return;
      }
      if (!guiaRaw) {
        omitidosGuia++;
        return;
      }

      const transMatch = transRaw
        ? db.transportes.find(
            (t) =>
              transRaw.toUpperCase().includes(t.placa.toUpperCase()) ||
              `${t.placa} (${t.tipo})`.toUpperCase() === transRaw.toUpperCase()
          )
        : null;

      const fechaFinal = /^\d{4}-\d{2}-\d{2}$/.test(fechaRaw) && fechaRaw >= hoy ? fechaRaw : hoy;

      pedidosProcesados.add(ped.id);
      payloads.push({
        pedidoId: ped.id,
        guiaDespacho: guiaRaw,
        fechaDespacho: fechaFinal,
        transporte: transMatch
          ? `${transMatch.placa} (${transMatch.tipo})`
          : transRaw || defaultTransporte,
        observaciones: obsRaw,
      });
    });

    if (payloads.length === 0) {
      onNotify(
        `No se encontraron despachos válidos (${omitidosNoExiste} pedido no pendiente, ${omitidosGuia} sin guía).`,
        'error'
      );
      return;
    }

    onConfirmarDespachoMasivo(payloads);
  }

  function handleConfirmar() {
    if (!pedidoActivo) return;
    if (!guiaDespacho.trim()) {
      onNotify('Ingresa el número de Guía de Remisión para autorizar la salida.', 'error');
      return;
    }
    if (fechaDespacho < hoy) {
      onNotify('La fecha de despacho no puede ser anterior al día de hoy.', 'error');
      return;
    }

    onConfirmarDespacho({
      pedidoId: pedidoActivo.id,
      guiaDespacho: guiaDespacho.trim(),
      fechaDespacho,
      transporte,
      observaciones: observaciones.trim(),
    });

    setGuiaDespacho('');
    setObservaciones('');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Despacho y Salida de Mercadería
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Confirma salidas manualmente o mediante importación Excel masiva con cubicaje total (m³) y descarga en Kardex.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ExcelImportExportBar
            onExportTemplate={handleExportarPlantilla}
            onImportRows={handleImportarExcel}
            onError={(msg) => onNotify(msg, 'error')}
          />
          <div className="text-right">
            <span className="block text-[11px] font-medium text-slate-500">Próximo despacho</span>
            <span className="font-mono text-sm font-bold text-sky-700">{proximaOrdenDespacho}</span>
          </div>
        </div>
      </div>

      {pendientes.length === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
          <h2 className="mt-3 font-display text-base font-bold text-slate-900">
            No hay pedidos pendientes de despacho
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Crea una orden de pedido seleccionando el stock de un cliente para habilitar su preparación y despacho.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('pedidos')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800"
          >
            <span>Crear Pedido</span>
          </button>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Cola de Pedidos Pendientes */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
            <h2 className="font-display border-b border-slate-100 pb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
              Cola de Despacho ({pendientes.length})
            </h2>
            <div className="mt-3 space-y-2">
              {pendientes.map((p) => {
                const activo = pedidoActivo?.id === p.id;
                const total = p.items.reduce((acc, i) => acc + i.cantidad, 0);
                const vol = p.items.reduce((acc, i) => acc + (i.volumen_total || 0), 0);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPedidoSeleccionadoId(p.id)}
                    className={`w-full rounded-lg border p-3.5 text-left transition-colors duration-100 ${
                      activo
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold">{p.orden}</span>
                      <span
                        className={`font-mono text-[11px] ${
                          activo ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {p.fecha}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold">{p.cliente_nombre}</p>
                    <p
                      className={`mt-1 font-mono text-[11px] tabular-nums ${
                        activo ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {total} und · {formatearVolumen(vol)} m³
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mesa de Confirmación de Despacho */}
          {pedidoActivo && (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs text-slate-500">
                    Pedido <span className="font-mono font-bold text-slate-900">{pedidoActivo.orden}</span>
                  </p>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {pedidoActivo.cliente_nombre}
                  </h2>
                  {pedidoActivo.observaciones && (
                    <p className="mt-0.5 text-xs text-slate-500">{pedidoActivo.observaciones}</p>
                  )}
                </div>
                <div className="text-right text-xs">
                  <span className="block text-slate-500">Volumen total a despachar</span>
                  <span className="font-mono text-base font-bold text-sky-700 tabular-nums">
                    {formatearVolumen(volumenPedidoActivo)} m³
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="des-guia" className="mb-1 block text-xs font-semibold text-slate-700">
                    N° Guía de Remisión *
                  </label>
                  <input
                    id="des-guia"
                    value={guiaDespacho}
                    onChange={(e) => setGuiaDespacho(e.target.value)}
                    placeholder="Ej: G001-0001842"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="des-fecha" className="mb-1 block text-xs font-semibold text-slate-700">
                    Fecha de Salida *
                  </label>
                  <input
                    id="des-fecha"
                    type="date"
                    min={hoy}
                    value={fechaDespacho}
                    onChange={(e) => setFechaDespacho(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="des-trans" className="mb-1 block text-xs font-semibold text-slate-700">
                    Transporte Asignado *
                  </label>
                  <select
                    id="des-trans"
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
              </div>

              <div>
                <label htmlFor="des-obs" className="mb-1 block text-xs font-semibold text-slate-700">
                  Observaciones de Despacho
                </label>
                <input
                  id="des-obs"
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder="Ej: Conductor verificado, salida puerta 2"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>

              {/* Lista de Picking con Volumen */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Ubicación</th>
                      <th className="px-4 py-2.5 font-semibold">SKU / Cód. Adic.</th>
                      <th className="px-4 py-2.5 font-semibold">Descripción</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Cantidad</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Vol. Unit.</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Vol. Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pedidoActivo.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-4 py-2.5 font-mono font-bold text-sky-700">
                          {it.ubicacion_id}
                        </td>
                        <td className="px-4 py-2.5 font-mono">
                          <div className="font-bold text-slate-900">{it.codigo}</div>
                          {it.cod_adic && (
                            <div className="text-[11px] text-slate-400">{it.cod_adic}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{it.descripcion}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-amber-700">
                          -{it.cantidad} {it.um}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                          {formatearVolumen(it.volumen_unitario)} m³
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatearVolumen(it.volumen_total)} m³
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleConfirmar}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-emerald-700 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirmar Salida y Descargar Stock</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Despachos recientes completados */}
      {despachados.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5">
            <Truck className="h-4 w-4 text-slate-500" />
            <h2 className="font-display text-sm font-bold text-slate-900">
              Despachos Completados Recientemente
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Despacho</th>
                  <th className="px-4 py-2.5 font-semibold">Pedido</th>
                  <th className="px-4 py-2.5 font-semibold">Fecha Salida</th>
                  <th className="px-4 py-2.5 font-semibold">Guía</th>
                  <th className="px-4 py-2.5 font-semibold">Cliente</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Volumen</th>
                  <th className="px-4 py-2.5 font-semibold">Transporte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {despachados.map((d) => {
                  const vol = d.items.reduce((acc, i) => acc + (i.volumen_total || 0), 0);
                  return (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold text-emerald-700">
                        {d.orden_despacho}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{d.orden}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{d.fecha_despacho}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{d.guia_despacho}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{d.cliente_nombre}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-sky-700">
                        {formatearVolumen(vol)} m³
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{d.transporte_despacho}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
