import { useMemo, useState } from 'react';
import { Lock, MousePointerClick } from 'lucide-react';
import { calcularVolumenTotal, formatearVolumen } from '../lib/volumen';
import { inferirNivelUbicacion } from '../services/wmsStore';
import type { WmsDatabase } from '../types/wms';

interface MapaCalorModuleProps {
  db: WmsDatabase;
}

type CriterioMapa = 'STOCK' | 'VOLUMEN' | 'ROTACION';

function obtenerColorCalor(valor: number, maxValor: number, bloqueada: boolean): string {
  if (bloqueada) {
    return 'border-red-300 bg-slate-200/80 text-slate-700 hover:border-red-500';
  }
  if (!valor || valor <= 0) {
    return 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-400';
  }
  const r = maxValor > 0 ? valor / maxValor : 0;
  if (r <= 0.25) {
    return 'border-sky-300 bg-sky-100 text-sky-950 hover:ring-2 hover:ring-sky-500/40';
  }
  if (r <= 0.55) {
    return 'border-amber-400 bg-amber-200 text-amber-950 hover:ring-2 hover:ring-amber-500/40';
  }
  if (r <= 0.8) {
    return 'border-orange-500 bg-orange-400 text-white hover:ring-2 hover:ring-orange-600/40';
  }
  return 'border-red-700 bg-red-600 text-white hover:ring-2 hover:ring-red-700/40';
}

export function MapaCalorModule({ db }: MapaCalorModuleProps) {
  const [bodegaCod, setBodegaCod] = useState(db.bodegas[0]?.codigo ?? '');
  const [criterio, setCriterio] = useState<CriterioMapa>('VOLUMEN');
  const [clienteFiltro, setClienteFiltro] = useState('TODOS');
  const [ubicacionActivaId, setUbicacionActivaId] = useState<string | null>(null);

  const bodega = db.bodegas.find((b) => b.codigo === bodegaCod) ?? db.bodegas[0] ?? null;

  const ubisBodega = useMemo(() => {
    if (!bodega) return [];
    return db.ubicaciones.filter((u) => u.bodega === bodega.codigo);
  }, [db.ubicaciones, bodega]);

  const { valores, maxVal, grupos } = useMemo(() => {
    const mapVal: Record<string, { val: number; stockTotal: number; volTotal: number; movs: number }> =
      {};
    let max = 0;
    const grp: Record<string, typeof ubisBodega> = {};

    ubisBodega.forEach((u) => {
      const itemsUbi = db.inventario.filter(
        (i) =>
          i.ubicacion_id === u.id &&
          i.cantidad > 0 &&
          (clienteFiltro === 'TODOS' || i.cliente_id === clienteFiltro)
      );

      const stockTotal = itemsUbi.reduce((acc, i) => acc + i.cantidad, 0);
      const volTotal = Number(
        itemsUbi
          .reduce((acc, i) => acc + calcularVolumenTotal(i.volumen_unitario, i.cantidad), 0)
          .toFixed(4)
      );

      const movs =
        clienteFiltro === 'TODOS'
          ? u.movimientos || 0
          : db.kardex.filter((k) => k.ubicacion_id === u.id && k.cliente_id === clienteFiltro).length;

      const val = criterio === 'STOCK' ? stockTotal : criterio === 'VOLUMEN' ? volTotal : movs;
      mapVal[u.id] = { val, stockTotal, volTotal, movs };
      if (val > max) max = val;

      if (!grp[u.eje1]) grp[u.eje1] = [];
      grp[u.eje1].push(u);
    });

    return { valores: mapVal, maxVal: max, grupos: grp };
  }, [ubisBodega, db.inventario, db.kardex, criterio, clienteFiltro]);

  const ubicacionDetalle = ubisBodega.find((u) => u.id === ubicacionActivaId) ?? null;
  const itemsDetalle = useMemo(() => {
    if (!ubicacionDetalle) return [];
    return db.inventario.filter(
      (i) =>
        i.ubicacion_id === ubicacionDetalle.id &&
        i.cantidad > 0 &&
        (clienteFiltro === 'TODOS' || i.cliente_id === clienteFiltro)
    );
  }, [db.inventario, ubicacionDetalle, clienteFiltro]);

  const volTotalDetalle = useMemo(
    () =>
      Number(
        itemsDetalle
          .reduce((acc, i) => acc + calcularVolumenTotal(i.volumen_unitario, i.cantidad), 0)
          .toFixed(4)
      ),
    [itemsDetalle]
  );

  function etiquetaCelda(m: { stockTotal: number; volTotal: number; movs: number }): string {
    if (criterio === 'VOLUMEN') return `${formatearVolumen(m.volTotal)} m³`;
    if (criterio === 'STOCK') return `Stk: ${m.stockTotal}`;
    return `Mov: ${m.movs}`;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">
          Mapa de Calor de Ubicaciones
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Visualiza ocupación por volumen (m³), unidades o rotación, identificando niveles Bajo/Alto y posiciones bloqueadas.
        </p>
      </div>

      {/* Barra de controles + leyenda */}
      <section className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="mapa-bod" className="mb-1 block text-xs font-semibold text-slate-600">
              Bodega
            </label>
            <select
              id="mapa-bod"
              value={bodega?.codigo ?? ''}
              onChange={(e) => {
                setBodegaCod(e.target.value);
                setUbicacionActivaId(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
            >
              {db.bodegas.map((b) => (
                <option key={b.codigo} value={b.codigo}>
                  {b.codigo} — {b.nombre} ({b.tipo})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mapa-crit" className="mb-1 block text-xs font-semibold text-slate-600">
              Criterio de Calor
            </label>
            <select
              id="mapa-crit"
              value={criterio}
              onChange={(e) => setCriterio(e.target.value as CriterioMapa)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
            >
              <option value="VOLUMEN">Volumen Ocupado (m³)</option>
              <option value="STOCK">Cantidad de Stock (Unidades/Cajas)</option>
              <option value="ROTACION">Rotación (Movimientos)</option>
            </select>
          </div>

          <div>
            <label htmlFor="mapa-cli" className="mb-1 block text-xs font-semibold text-slate-600">
              Cliente en Almacén
            </label>
            <select
              id="mapa-cli"
              value={clienteFiltro}
              onChange={(e) => setClienteFiltro(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
            >
              <option value="TODOS">Todos los clientes (Consolidado)</option>
              {db.clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-slate-300 bg-slate-100" />
            Vacía
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-sky-300 bg-sky-100" />
            Baja
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-amber-400 bg-amber-200" />
            Media
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-orange-500 bg-orange-400" />
            Alta
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-red-700 bg-red-600" />
            Crítica
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-red-300 bg-slate-200" />
            Bloqueada
          </span>
        </div>
      </section>

      {/* Mapa + Panel Inspector */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          {!bodega || ubisBodega.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              Crea una bodega y sus ubicaciones en Configuración para visualizar el mapa de calor.
            </div>
          ) : (
            Object.keys(grupos)
              .sort()
              .map((eje1) => {
                const lista = grupos[eje1];
                if (bodega.tipo === 'PISO') {
                  return (
                    <div key={eje1} className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                        <span className="font-display font-bold text-slate-800">
                          Pasillo {eje1} · Zona Piso
                        </span>
                        <span className="text-slate-500">{lista.length} ubicaciones</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {[...lista]
                          .sort((a, b) => a.eje2.localeCompare(b.eje2))
                          .map((u) => {
                            const m = valores[u.id] ?? {
                              val: 0,
                              stockTotal: 0,
                              volTotal: 0,
                              movs: 0,
                            };
                            const selected = ubicacionActivaId === u.id;
                            const nivel = inferirNivelUbicacion(u);
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => setUbicacionActivaId(u.id)}
                                className={`rounded-lg border p-3 text-left transition-colors duration-100 ${obtenerColorCalor(
                                  m.val,
                                  maxVal,
                                  Boolean(u.bloqueada)
                                )} ${selected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-mono text-xs font-bold">{u.id}</span>
                                  {u.bloqueada ? (
                                    <Lock className="h-3 w-3 shrink-0 text-red-600" />
                                  ) : (
                                    <span className="font-mono text-[10px] opacity-75">{nivel}</span>
                                  )}
                                </div>
                                <div className="mt-1 font-mono text-[11px] tabular-nums font-medium">
                                  {u.bloqueada ? 'Bloqueada' : etiquetaCelda(m)}
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  );
                }

                const alturas = [...new Set(lista.map((u) => u.altura ?? '01'))].sort().reverse();
                const posiciones = [...new Set(lista.map((u) => u.eje2))].sort();

                return (
                  <div key={eje1} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                      <span className="font-display font-bold text-slate-800">
                        Rack {eje1} · {bodega.codigo}
                      </span>
                      <span className="text-slate-500">{lista.length} ubicaciones</span>
                    </div>
                    <div className="space-y-2">
                      {alturas.map((alt) => (
                        <div key={alt} className="flex items-center gap-2">
                          <span className="w-12 shrink-0 font-mono text-[11px] font-semibold text-slate-400">
                            Niv {alt}
                          </span>
                          <div
                            className="grid flex-1 gap-2"
                            style={{
                              gridTemplateColumns: `repeat(${posiciones.length}, minmax(0, 1fr))`,
                            }}
                          >
                            {posiciones.map((pos) => {
                              const u = lista.find((x) => x.eje2 === pos && x.altura === alt);
                              if (!u) {
                                return (
                                  <div
                                    key={`${alt}-${pos}`}
                                    className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-300"
                                  >
                                    —
                                  </div>
                                );
                              }
                              const m = valores[u.id] ?? {
                                val: 0,
                                stockTotal: 0,
                                volTotal: 0,
                                movs: 0,
                              };
                              const selected = ubicacionActivaId === u.id;
                              const nivel = inferirNivelUbicacion(u);
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() => setUbicacionActivaId(u.id)}
                                  className={`rounded-lg border p-2.5 text-left transition-colors duration-100 ${obtenerColorCalor(
                                    m.val,
                                    maxVal,
                                    Boolean(u.bloqueada)
                                  )} ${selected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="truncate font-mono text-[11px] font-bold">
                                      {u.id}
                                    </span>
                                    {u.bloqueada ? (
                                      <Lock className="h-3 w-3 shrink-0 text-red-600" />
                                    ) : (
                                      <span className="font-mono text-[9px] opacity-75">
                                        {nivel === 'BAJO' ? 'B' : 'A'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 font-mono text-[11px] tabular-nums font-medium">
                                    {u.bloqueada ? 'Bloqueada' : etiquetaCelda(m)}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
          )}
        </div>

        {/* Panel lateral de inspección */}
        <aside className="lg:col-span-4">
          <div className="sticky top-20 rounded-xl border border-slate-200 bg-white p-5">
            {!ubicacionDetalle ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <MousePointerClick className="mx-auto mb-2.5 h-7 w-7 opacity-60" />
                Selecciona cualquier ubicación del mapa para inspeccionar su stock por cliente, nivel, volumen (m³) y rotación.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500">
                      Ubicación seleccionada
                    </span>
                    <h3 className="font-mono text-lg font-bold text-slate-900">
                      {ubicacionDetalle.id}
                    </h3>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <div className="font-semibold text-sky-700">{ubicacionDetalle.tipo}</div>
                    <div
                      className={`text-[11px] font-bold ${
                        inferirNivelUbicacion(ubicacionDetalle) === 'BAJO'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      Nivel {inferirNivelUbicacion(ubicacionDetalle)}
                    </div>
                  </div>
                </div>

                {ubicacionDetalle.bloqueada && (
                  <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>Ubicación bloqueada para ingresos, picking y traslados.</span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 border-b border-slate-100 pb-4 text-xs">
                  <div>
                    <span className="block text-slate-500">Bodega</span>
                    <span className="font-mono font-bold text-slate-900">
                      {ubicacionDetalle.bodega}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Volumen</span>
                    <span className="font-mono tabular-nums font-bold text-sky-700">
                      {formatearVolumen(volTotalDetalle)} m³
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Rotación</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {ubicacionDetalle.movimientos || 0} movs
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-700">
                    Mercadería Alojada ({itemsDetalle.length})
                  </h4>

                  {itemsDetalle.length === 0 ? (
                    <p className="py-4 text-center text-xs italic text-slate-400">
                      Ubicación libre sin existencias asignadas.
                    </p>
                  ) : (
                    <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                      {itemsDetalle.map((it) => {
                        const volItem = calcularVolumenTotal(it.volumen_unitario, it.cantidad);
                        return (
                          <div
                            key={it.id}
                            className="space-y-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono font-bold text-slate-900">
                                {it.codigo}
                              </span>
                              <span className="font-mono tabular-nums font-bold text-emerald-700">
                                {it.cantidad} {it.um}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-slate-800">{it.descripcion}</p>
                            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[11px] text-slate-500">
                              <span>
                                <strong className="text-slate-700">{it.cliente_nombre}</strong> ·{' '}
                                {it.almacen_estado}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-sky-700">
                                {formatearVolumen(volItem)} m³
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
