import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, Download } from 'lucide-react';
import { exportToCsv } from '../lib/security';
import { formatearVolumen } from '../lib/volumen';
import { obtenerFechaHoy } from '../services/wmsStore';
import type { TipoMovimiento, WmsDatabase } from '../types/wms';

type ModoCalendario = 'TODOS' | 'DIA' | 'MES' | 'ANIO';

interface KardexModuleProps {
  db: WmsDatabase;
}

export function KardexModule({ db }: KardexModuleProps) {
  const hoy = obtenerFechaHoy();
  const [modoCalendario, setModoCalendario] = useState<ModoCalendario>('TODOS');
  const [fechaDia, setFechaDia] = useState(hoy);
  const [fechaMes, setFechaMes] = useState(hoy.slice(0, 7));
  const [fechaAnio, setFechaAnio] = useState(hoy.slice(0, 4));
  const [tipoFiltro, setTipoFiltro] = useState<'TODOS' | TipoMovimiento>('TODOS');
  const [clienteFiltro, setClienteFiltro] = useState('TODOS');
  const [fCodigo, setFCodigo] = useState('');
  const [fCodAdic, setFCodAdic] = useState('');
  const [fDescripcion, setFDescripcion] = useState('');
  const [fCantidad, setFCantidad] = useState('');

  const filtrados = useMemo(() => {
    const cod = fCodigo.trim().toLowerCase();
    const adic = fCodAdic.trim().toLowerCase();
    const desc = fDescripcion.trim().toLowerCase();
    const cant = fCantidad.trim();

    return db.kardex.filter((k) => {
      if (modoCalendario === 'DIA' && fechaDia && k.fecha !== fechaDia) return false;
      if (modoCalendario === 'MES' && fechaMes && !k.fecha.startsWith(fechaMes)) return false;
      if (modoCalendario === 'ANIO' && fechaAnio && !k.fecha.startsWith(fechaAnio)) return false;
      if (tipoFiltro !== 'TODOS' && k.tipo_movimiento !== tipoFiltro) return false;
      if (clienteFiltro !== 'TODOS' && k.cliente_id !== clienteFiltro) return false;
      if (cod && !k.codigo.toLowerCase().includes(cod)) return false;
      if (adic && !(k.cod_adic || '').toLowerCase().includes(adic)) return false;
      if (desc && !(k.descripcion || '').toLowerCase().includes(desc)) return false;
      if (cant !== '' && Number(k.cantidad) !== Number(cant)) return false;
      return true;
    });
  }, [
    db.kardex,
    modoCalendario,
    fechaDia,
    fechaMes,
    fechaAnio,
    tipoFiltro,
    clienteFiltro,
    fCodigo,
    fCodAdic,
    fDescripcion,
    fCantidad,
  ]);

  const volumenFiltrado = useMemo(
    () => Number(filtrados.reduce((acc, k) => acc + (k.volumen_total || 0), 0).toFixed(4)),
    [filtrados]
  );

  function handleExportCsv() {
    exportToCsv(
      `kardex-wms-${hoy}.csv`,
      [
        'Fecha',
        'Movimiento',
        'Orden',
        'Guía',
        'Cliente',
        'Ubicación Origen',
        'Ubicación Destino',
        'Código',
        'Cód. Adic.',
        'Descripción',
        'UM',
        'Estado',
        'Cantidad',
        'Vol. Unit. (m3)',
        'Vol. Total (m3)',
        'Observaciones',
      ],
      filtrados.map((k) => [
        k.fecha,
        k.tipo_movimiento,
        k.orden,
        k.guia,
        k.cliente_nombre,
        k.ubicacion_origen || '',
        k.ubicacion_id,
        k.codigo,
        k.cod_adic,
        k.descripcion,
        k.um,
        k.almacen,
        k.tipo_movimiento === 'SALIDA' ? -k.cantidad : k.cantidad,
        k.volumen_unitario,
        k.volumen_total,
        k.observaciones,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Kardex de Movimientos
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Auditoría consolidada de ingresos, salidas y traslados con volumen operado (m³).
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filtrados.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Exportar CSV</span>
        </button>
      </div>

      {/* Panel de Filtros */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
              {(['TODOS', 'DIA', 'MES', 'ANIO'] as ModoCalendario[]).map((modo) => (
                <button
                  key={modo}
                  type="button"
                  onClick={() => setModoCalendario(modo)}
                  className={`rounded-md px-3 py-1 transition-colors whitespace-nowrap ${
                    modoCalendario === modo
                      ? 'bg-white font-semibold text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {modo === 'TODOS' ? 'Todos' : modo === 'DIA' ? 'Día' : modo === 'MES' ? 'Mes' : 'Año'}
                </button>
              ))}
            </div>

            {modoCalendario === 'DIA' && (
              <input
                type="date"
                value={fechaDia}
                onChange={(e) => setFechaDia(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs outline-none focus:border-slate-900"
              />
            )}
            {modoCalendario === 'MES' && (
              <input
                type="month"
                value={fechaMes}
                onChange={(e) => setFechaMes(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs outline-none focus:border-slate-900"
              />
            )}
            {modoCalendario === 'ANIO' && (
              <input
                type="number"
                min={2020}
                max={2035}
                value={fechaAnio}
                onChange={(e) => setFechaAnio(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs outline-none focus:border-slate-900"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={tipoFiltro}
              onChange={(e) => setTipoFiltro(e.target.value as 'TODOS' | TipoMovimiento)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-slate-900"
            >
              <option value="TODOS">Todos los movimientos</option>
              <option value="INGRESO">Solo Ingresos</option>
              <option value="SALIDA">Solo Salidas</option>
              <option value="TRASLADO">Solo Traslados</option>
            </select>

            <select
              value={clienteFiltro}
              onChange={(e) => setClienteFiltro(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-slate-900"
            >
              <option value="TODOS">Todos los clientes</option>
              {db.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            value={fCodigo}
            onChange={(e) => setFCodigo(e.target.value)}
            placeholder="Filtrar por Código SKU..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
          />
          <input
            value={fCodAdic}
            onChange={(e) => setFCodAdic(e.target.value)}
            placeholder="Filtrar por Cód. Adic..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
          />
          <input
            value={fDescripcion}
            onChange={(e) => setFDescripcion(e.target.value)}
            placeholder="Filtrar por Descripción..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
          />
          <input
            type="number"
            step="0.01"
            value={fCantidad}
            onChange={(e) => setFCantidad(e.target.value)}
            placeholder="Cantidad exacta..."
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-slate-900"
          />
        </div>
      </section>

      {/* Tabla de Kardex */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 text-xs text-slate-500">
          <span>
            Mostrando <strong className="font-mono text-slate-900">{filtrados.length}</strong>{' '}
            movimientos
          </span>
          <span>
            Volumen operado filtrado:{' '}
            <strong className="font-mono tabular-nums text-sky-700">
              {formatearVolumen(volumenFiltrado)} m³
            </strong>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Orden / Guía</th>
                <th className="px-4 py-3 font-semibold">Cliente</th>
                <th className="px-4 py-3 font-semibold">Ubicación</th>
                <th className="px-4 py-3 font-semibold">Código</th>
                <th className="px-4 py-3 font-semibold">Descripción</th>
                <th className="px-4 py-3 text-right font-semibold">Cantidad</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Unit.</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtrados.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    No existen movimientos en el Kardex con los criterios seleccionados.
                  </td>
                </tr>
              ) : (
                filtrados.map((k) => {
                  const esIngreso = k.tipo_movimiento === 'INGRESO';
                  const esTraslado = k.tipo_movimiento === 'TRASLADO';
                  return (
                    <tr key={k.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {k.fecha}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            esIngreso
                              ? 'text-emerald-700'
                              : esTraslado
                                ? 'text-sky-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {esIngreso ? (
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          ) : esTraslado ? (
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          )}
                          {esIngreso ? 'Ingreso' : esTraslado ? 'Traslado' : 'Salida'}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{k.orden}</div>
                        <div className="font-mono text-[11px] text-slate-500">{k.guia || 'Interno'}</div>
                      </td>
                      <td className="max-w-[150px] truncate px-4 py-3 font-medium text-slate-800">
                        {k.cliente_nombre}
                      </td>
                      <td className="px-4 py-3 font-mono whitespace-nowrap">
                        {esTraslado && k.ubicacion_origen ? (
                          <span>
                            <span className="text-slate-500">{k.ubicacion_origen}</span>
                            <span className="mx-1 text-slate-400">→</span>
                            <span className="font-semibold text-sky-700">{k.ubicacion_id}</span>
                          </span>
                        ) : (
                          <span className="font-semibold text-sky-700">{k.ubicacion_id}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{k.codigo}</div>
                        {k.cod_adic && (
                          <div className="font-mono text-[11px] text-slate-400">{k.cod_adic}</div>
                        )}
                      </td>
                      <td className="max-w-[180px] truncate px-4 py-3 text-slate-700">
                        {k.descripcion}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          esIngreso
                            ? 'text-emerald-700'
                            : esTraslado
                              ? 'text-sky-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {esIngreso ? '+' : esTraslado ? '' : '-'}
                        {k.cantidad} {k.um}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatearVolumen(k.volumen_unitario)} m³
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatearVolumen(k.volumen_total)} m³
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
