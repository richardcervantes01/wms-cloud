import { ArrowDownLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, Flame, PackagePlus } from 'lucide-react';
import { calcularVolumenTotal, formatearVolumen } from '../lib/volumen';
import { obtenerFechaLegible } from '../services/wmsStore';
import type { ModuloActivo, SesionUsuario, WmsDatabase } from '../types/wms';

interface DashboardModuleProps {
  db: WmsDatabase;
  sesion: SesionUsuario;
  onNavigate: (modulo: ModuloActivo) => void;
}

export function DashboardModule({ db, sesion, onNavigate }: DashboardModuleProps) {
  const totalUbis = db.ubicaciones.length;
  const ubisOcupadas = new Set(db.inventario.filter((i) => i.cantidad > 0).map((i) => i.ubicacion_id)).size;
  const pctOcupacion = totalUbis > 0 ? Math.round((ubisOcupadas / totalUbis) * 100) : 0;

  const stockTotal = db.inventario.reduce((acc, item) => acc + item.cantidad, 0);
  const volumenTotalAlmacen = Number(
    db.inventario
      .reduce((acc, item) => acc + calcularVolumenTotal(item.volumen_unitario, item.cantidad), 0)
      .toFixed(4)
  );
  const clientesConStock = new Set(
    db.inventario.filter((i) => i.cantidad > 0).map((i) => i.cliente_id)
  ).size;
  const pedidosPendientes = db.pedidos.filter((p) => p.estado === 'PENDIENTE').length;

  const stockPorClienteMap = new Map<
    string,
    { nombre: string; cantidad: number; volumen: number; ubicaciones: Set<string> }
  >();
  db.clientes.forEach((c) => {
    stockPorClienteMap.set(c.id, {
      nombre: c.nombre,
      cantidad: 0,
      volumen: 0,
      ubicaciones: new Set(),
    });
  });
  db.inventario.forEach((item) => {
    if (item.cantidad <= 0) return;
    const entry = stockPorClienteMap.get(item.cliente_id) ?? {
      nombre: item.cliente_nombre,
      cantidad: 0,
      volumen: 0,
      ubicaciones: new Set<string>(),
    };
    entry.cantidad += item.cantidad;
    entry.volumen += calcularVolumenTotal(item.volumen_unitario, item.cantidad);
    entry.ubicaciones.add(item.ubicacion_id);
    stockPorClienteMap.set(item.cliente_id, entry);
  });

  const distribucionClientes = Array.from(stockPorClienteMap.entries())
    .map(([id, data]) => ({
      id,
      nombre: data.nombre,
      cantidad: data.cantidad,
      volumen: Number(data.volumen.toFixed(4)),
      ubicacionesCount: data.ubicaciones.size,
      porcentaje: stockTotal > 0 ? Math.round((data.cantidad / stockTotal) * 100) : 0,
    }))
    .sort((a, b) => b.cantidad - a.cantidad);

  const resumenBodegas = db.bodegas.map((b) => {
    const ubisBod = db.ubicaciones.filter((u) => u.bodega === b.codigo);
    const invBod = db.inventario.filter(
      (i) => i.cantidad > 0 && ubisBod.some((u) => u.id === i.ubicacion_id)
    );
    const ocupBod = new Set(invBod.map((i) => i.ubicacion_id)).size;
    const volBod = Number(
      invBod
        .reduce((acc, i) => acc + calcularVolumenTotal(i.volumen_unitario, i.cantidad), 0)
        .toFixed(4)
    );
    const pct = ubisBod.length > 0 ? Math.round((ocupBod / ubisBod.length) * 100) : 0;
    return {
      ...b,
      totalUbis: ubisBod.length,
      ocupadas: ocupBod,
      volBod,
      pct,
    };
  });

  const recientes = db.kardex.slice(0, 7);

  return (
    <div className="space-y-6">
      {/* Encabezado Ejecutivo del Almacén Unificado */}
      <section className="exec-blueprint-grid rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-7 text-white sm:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-medium text-sky-400">Almacén Unificado Multicliente</span>
              <span aria-hidden="true">·</span>
              <span>{obtenerFechaLegible()}</span>
              <span aria-hidden="true">·</span>
              <span>{db.bodegas.length} bodegas activas</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Bienvenido, {sesion.nombre}
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Vista consolidada de operaciones, cubicaje total en m³ y existencias de todos los
              clientes dentro del almacén.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('recepcion')}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-sky-500 whitespace-nowrap"
            >
              <PackagePlus className="h-4 w-4" />
              <span>Nueva Recepción</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mapa')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-800 whitespace-nowrap"
            >
              <Flame className="h-4 w-4 text-sky-400" />
              <span>Mapa de Calor</span>
            </button>
          </div>
        </div>
      </section>

      {/* Franja de 4 Indicadores Clave (KPIs) con Tabular Numerals */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Ocupación de Almacén</p>
          <div className="mt-2 flex items-baseline justify-between">
            <p className="font-display tabular-nums text-3xl font-bold text-slate-900">
              {pctOcupacion}%
            </p>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              {ubisOcupadas} / {totalUbis}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                pctOcupacion >= 85
                  ? 'bg-red-600'
                  : pctOcupacion >= 60
                    ? 'bg-amber-500'
                    : 'bg-sky-600'
              }`}
              style={{ width: `${pctOcupacion}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">Ubicaciones con inventario activo</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Volumen y Stock Consolidado</p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-display tabular-nums text-3xl font-bold text-slate-900">
              {formatearVolumen(volumenTotalAlmacen)}
              <span className="ml-1 text-base font-semibold text-sky-700">m³</span>
            </p>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            <strong className="font-mono text-slate-800">{stockTotal.toLocaleString('es-PE')}</strong>{' '}
            unidades/cajas en {db.productos.length} SKUs
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Clientes en Almacén</p>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="font-display tabular-nums text-3xl font-bold text-slate-900">
              {clientesConStock}
            </p>
            <span className="text-xs text-slate-500">de {db.clientes.length} registrados</span>
          </div>
          <p className="mt-3 text-xs text-slate-500">Operando en infraestructura compartida</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Pedidos Pendientes</p>
          <div className="mt-2 flex items-baseline justify-between">
            <p className="font-display tabular-nums text-3xl font-bold text-slate-900">
              {pedidosPendientes}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('despacho')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900"
            >
              Ir a despacho
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {db.kardex.length.toLocaleString('es-PE')} movimientos históricos en Kardex
          </p>
        </div>
      </section>

      {/* Panel Operativo de 2 Columnas */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Últimos Movimientos del Kardex */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Últimos Movimientos del Kardex
              </h2>
              <p className="text-xs text-slate-500">
                Ingresos, salidas y traslados recientes con cubicaje en m³
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('kardex')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              <span>Ver todo</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Fecha</th>
                  <th className="px-4 py-3 font-semibold">Tipo</th>
                  <th className="px-4 py-3 font-semibold">Orden</th>
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-4 py-3 font-semibold">Producto</th>
                  <th className="px-4 py-3 text-right font-semibold">Cantidad</th>
                  <th className="px-4 py-3 text-right font-semibold">Volumen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recientes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      Aún no existen movimientos registrados. Registra tu primera recepción para
                      comenzar.
                    </td>
                  </tr>
                ) : (
                  recientes.map((k) => {
                    const esIngreso = k.tipo_movimiento === 'INGRESO';
                    const esTraslado = k.tipo_movimiento === 'TRASLADO';
                    return (
                      <tr key={k.id} className="transition-colors hover:bg-slate-50/80">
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
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {k.orden}
                        </td>
                        <td className="max-w-[140px] truncate px-4 py-3 text-slate-700">
                          {k.cliente_nombre}
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3 text-slate-700">
                          <span className="font-mono font-semibold text-slate-900">{k.codigo}</span>{' '}
                          <span className="text-slate-400">·</span> {k.descripcion}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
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
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatearVolumen(k.volumen_total)} m³
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Participación por Cliente y Capacidad por Bodega */}
        <div className="space-y-6 xl:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Stock y Volumen por Cliente
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('ubicaciones')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900"
              >
                Detalle
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {distribucionClientes.length === 0 ? (
                <p className="text-xs text-slate-500">No hay clientes registrados.</p>
              ) : (
                distribucionClientes.map((cli) => (
                  <div key={cli.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-slate-800">{cli.nombre}</span>
                      <span className="font-mono tabular-nums font-semibold text-sky-700 whitespace-nowrap">
                        {formatearVolumen(cli.volumen)} m³
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-900"
                        style={{ width: `${cli.porcentaje}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {cli.cantidad.toLocaleString('es-PE')} und/cajas ({cli.porcentaje}%) ·{' '}
                      {cli.ubicacionesCount}{' '}
                      {cli.ubicacionesCount === 1 ? 'ubicación' : 'ubicaciones'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">
              Capacidad y Cubicaje por Bodega
            </h2>
            <div className="mt-4 space-y-3.5">
              {resumenBodegas.map((bod) => (
                <div
                  key={bod.codigo}
                  className="flex items-center justify-between border-b border-slate-100 pb-3 last:border-b-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{bod.codigo}</span>
                      <span className="text-slate-300">·</span>
                      <span className="truncate font-medium text-slate-700">{bod.nombre}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {bod.tipo} · {bod.ocupadas}/{bod.totalUbis} ubic. ·{' '}
                      <span className="font-mono font-semibold text-sky-700">
                        {formatearVolumen(bod.volBod)} m³
                      </span>
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                    {bod.pct}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
