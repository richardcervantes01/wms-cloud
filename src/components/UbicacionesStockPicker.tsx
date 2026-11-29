import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, LayoutGrid, List, MapPin } from 'lucide-react';
import { calcularVolumenTotal, formatearVolumen } from '../lib/volumen';
import { compararUbicacionesPorNivel, inferirNivelUbicacion } from '../services/wmsStore';
import type { InventarioItem, NivelUbicacion, Ubicacion, WmsDatabase } from '../types/wms';

export interface StockSlotSelectable extends InventarioItem {
  disponible: number;
  nivel: NivelUbicacion;
}

interface UbicacionesStockPickerProps {
  db: WmsDatabase;
  slots: StockSlotSelectable[];
  selectedSlotId: string | null;
  onSelectSlot: (slot: StockSlotSelectable) => void;
  activeSku: string;
  showCliente?: boolean;
  titulo?: string;
  subtitulo?: string;
}

export function UbicacionesStockPicker({
  db,
  slots,
  selectedSlotId,
  onSelectSlot,
  activeSku,
  showCliente = false,
  titulo = 'Ubicaciones Disponibles para el SKU Activo',
  subtitulo = 'Solo se muestran ubicaciones activas con stock del SKU seleccionado (Nivel Bajo primero, luego Nivel Alto).',
}: UbicacionesStockPickerProps) {
  const [bodegaFiltro, setBodegaFiltro] = useState<string>('TODAS');
  const [vista, setVista] = useState<'mapa' | 'tabla'>('mapa');

  const mapaUbicaciones = useMemo(() => {
    const map = new Map<string, Ubicacion>();
    db.ubicaciones.forEach((u) => map.set(u.id, u));
    return map;
  }, [db.ubicaciones]);

  // Filtrar estrictamente por SKU activo, bodega, sin ubicaciones bloqueadas y ordenar Nivel BAJO -> Nivel ALTO
  const slotsFiltrados = useMemo(() => {
    const skuNorm = activeSku.trim().toUpperCase();
    return slots
      .filter((s) => {
        if (s.disponible <= 0) return false;
        const ubi = mapaUbicaciones.get(s.ubicacion_id);
        if (ubi?.bloqueada) return false;
        if (skuNorm && s.codigo.toUpperCase() !== skuNorm) return false;
        if (bodegaFiltro !== 'TODAS' && !s.ubicacion_id.startsWith(`${bodegaFiltro}-`)) {
          return false;
        }
        return true;
      })
      .map((s) => {
        const ubi = mapaUbicaciones.get(s.ubicacion_id);
        const nivel = ubi ? inferirNivelUbicacion(ubi) : s.nivel;
        return { ...s, nivel };
      })
      .sort((a, b) => {
        const nA = a.nivel === 'BAJO' ? 0 : 1;
        const nB = b.nivel === 'BAJO' ? 0 : 1;
        if (nA !== nB) return nA - nB;
        const cmpUbi = a.ubicacion_id.localeCompare(b.ubicacion_id);
        if (cmpUbi !== 0) return cmpUbi;
        return a.codigo.localeCompare(b.codigo);
      });
  }, [slots, mapaUbicaciones, activeSku, bodegaFiltro]);

  // Agrupar slots por ubicación (conservando únicamente ubicaciones con stock del SKU activo)
  const ubicacionesAgrupadas = useMemo(() => {
    const porUbi = new Map<
      string,
      { ubicacion: Ubicacion | undefined; ubicacionId: string; nivel: NivelUbicacion; items: StockSlotSelectable[] }
    >();

    slotsFiltrados.forEach((slot) => {
      const prev = porUbi.get(slot.ubicacion_id);
      if (prev) {
        prev.items.push(slot);
      } else {
        porUbi.set(slot.ubicacion_id, {
          ubicacion: mapaUbicaciones.get(slot.ubicacion_id),
          ubicacionId: slot.ubicacion_id,
          nivel: slot.nivel,
          items: [slot],
        });
      }
    });

    const todas = Array.from(porUbi.values()).sort((a, b) => {
      if (a.ubicacion && b.ubicacion) {
        return compararUbicacionesPorNivel(a.ubicacion, b.ubicacion);
      }
      const nA = a.nivel === 'BAJO' ? 0 : 1;
      const nB = b.nivel === 'BAJO' ? 0 : 1;
      if (nA !== nB) return nA - nB;
      return a.ubicacionId.localeCompare(b.ubicacionId);
    });

    return {
      bajo: todas.filter((g) => g.nivel === 'BAJO'),
      alto: todas.filter((g) => g.nivel === 'ALTO'),
      total: todas.length,
    };
  }, [slotsFiltrados, mapaUbicaciones]);

  const slotSeleccionado = useMemo(
    () => slotsFiltrados.find((s) => s.id === selectedSlotId) ?? null,
    [slotsFiltrados, selectedSlotId]
  );

  const slotsEnUbicacionActiva = useMemo(() => {
    if (!slotSeleccionado) return [];
    return slotsFiltrados.filter((s) => s.ubicacion_id === slotSeleccionado.ubicacion_id);
  }, [slotsFiltrados, slotSeleccionado]);

  function renderTarjetasGrupo(
    grupos: typeof ubicacionesAgrupadas.bajo,
    etiquetaNivel: string,
    esBajo: boolean
  ) {
    if (grupos.length === 0) return null;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            {esBajo ? (
              <ArrowDown className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <ArrowUp className="h-3.5 w-3.5 text-amber-700" />
            )}
            <span
              className={`font-display font-bold ${
                esBajo ? 'text-emerald-800' : 'text-amber-800'
              }`}
            >
              {etiquetaNivel}
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {grupos.length} {grupos.length === 1 ? 'ubicación' : 'ubicaciones'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {grupos.map((g) => {
            const estaSeleccionada = slotSeleccionado?.ubicacion_id === g.ubicacionId;
            const totalDisp = Number(g.items.reduce((acc, s) => acc + s.disponible, 0).toFixed(2));
            const totalVol = g.items.reduce(
              (acc, s) => acc + calcularVolumenTotal(s.volumen_unitario, s.disponible),
              0
            );
            const primero = g.items[0];
            return (
              <button
                key={g.ubicacionId}
                type="button"
                onClick={() => {
                  const actual = g.items.find((s) => s.id === selectedSlotId);
                  onSelectSlot(actual ?? primero);
                }}
                className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors duration-100 ${
                  estaSeleccionada
                    ? 'border-sky-600 bg-sky-50 ring-1 ring-sky-600'
                    : 'border-slate-300 bg-white hover:border-slate-900 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      estaSeleccionada ? 'text-sky-800' : 'text-slate-900'
                    }`}
                  >
                    {g.ubicacionId}
                  </span>
                  {estaSeleccionada ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  ) : (
                    <span
                      className={`font-mono text-[10px] font-semibold ${
                        esBajo ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {esBajo ? 'BAJO' : 'ALTO'}
                    </span>
                  )}
                </div>

                <div className="mt-1.5 space-y-0.5">
                  <p className="truncate font-mono text-[11px] font-semibold text-slate-800">
                    {primero.codigo}
                  </p>
                  {showCliente && (
                    <p className="truncate text-[10px] text-slate-500">
                      {g.items.length === 1 ? primero.cliente_nombre : `${g.items.length} lotes`}
                    </p>
                  )}
                  <div className="flex items-baseline justify-between gap-1 pt-0.5 font-mono text-[11px] tabular-nums">
                    <span className="font-bold text-slate-900">
                      {totalDisp} {primero.um}
                    </span>
                    <span className="text-[10px] text-sky-700">
                      {formatearVolumen(totalVol)} m³
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 text-sky-700" />
            <h3 className="font-display text-xs font-bold text-slate-900">{titulo}</h3>
            {activeSku && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-xs font-bold text-sky-700">{activeSku}</span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {ubicacionesAgrupadas.total}{' '}
              {ubicacionesAgrupadas.total === 1 ? 'ubicación con stock' : 'ubicaciones con stock'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">{subtitulo}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar bodega"
            value={bodegaFiltro}
            onChange={(e) => setBodegaFiltro(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-slate-900"
          >
            <option value="TODAS">Todas las bodegas</option>
            {db.bodegas.map((b) => (
              <option key={b.codigo} value={b.codigo}>
                {b.codigo} — {b.nombre}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setVista('mapa')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors duration-100 whitespace-nowrap ${
                vista === 'mapa'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Ubicaciones</span>
            </button>
            <button
              type="button"
              onClick={() => setVista('tabla')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors duration-100 whitespace-nowrap ${
                vista === 'tabla'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Tabla</span>
            </button>
          </div>
        </div>
      </div>

      {!activeSku ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
          Carga o selecciona primero un SKU en la lista superior para visualizar únicamente sus
          ubicaciones disponibles (Nivel Bajo primero, luego Nivel Alto).
        </div>
      ) : ubicacionesAgrupadas.total === 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-5 text-center text-xs font-medium text-amber-900">
          No hay ubicaciones activas (desbloqueadas) con stock disponible para{' '}
          <span className="font-mono font-bold">{activeSku}</span>.
        </div>
      ) : vista === 'mapa' ? (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
          {renderTarjetasGrupo(ubicacionesAgrupadas.bajo, 'Nivel Bajo (Primeras filas)', true)}
          {ubicacionesAgrupadas.bajo.length > 0 && ubicacionesAgrupadas.alto.length > 0 && (
            <div className="border-t border-slate-200" />
          )}
          {renderTarjetasGrupo(ubicacionesAgrupadas.alto, 'Nivel Alto', false)}

          {slotSeleccionado && slotsEnUbicacionActiva.length > 1 && (
            <div className="border-t border-slate-200 pt-3">
              <p className="mb-2 text-xs font-semibold text-slate-700">
                Lotes disponibles de <span className="font-mono">{activeSku}</span> en{' '}
                <span className="font-mono text-sky-700">{slotSeleccionado.ubicacion_id}</span>:
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {slotsEnUbicacionActiva.map((slot) => {
                  const activo = slot.id === slotSeleccionado.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => onSelectSlot(slot)}
                      className={`rounded-lg border p-2.5 text-left text-xs transition-colors duration-100 ${
                        activo
                          ? 'border-sky-600 bg-white ring-1 ring-sky-600'
                          : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {slot.almacen_estado}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-sky-700">
                          {slot.disponible} {slot.um}
                        </span>
                      </div>
                      {showCliente && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-600">
                          {slot.cliente_nombre}
                        </p>
                      )}
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        {formatearVolumen(slot.volumen_unitario)} m³/{slot.um}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Nivel</th>
                <th className="px-3 py-2.5 font-semibold">Ubicación</th>
                {showCliente && <th className="px-3 py-2.5 font-semibold">Cliente</th>}
                <th className="px-3 py-2.5 font-semibold">SKU</th>
                <th className="px-3 py-2.5 font-semibold">Estado</th>
                <th className="px-3 py-2.5 text-right font-semibold">Disponible</th>
                <th className="px-3 py-2.5 text-right font-semibold">Vol. Unit.</th>
                <th className="px-3 py-2.5 text-center font-semibold">Elegir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {slotsFiltrados.map((s) => {
                const activo = s.id === slotSeleccionado?.id;
                return (
                  <tr
                    key={s.id}
                    onClick={() => onSelectSlot(s)}
                    className={`cursor-pointer transition-colors duration-100 ${
                      activo ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2 font-mono text-[11px] font-bold whitespace-nowrap">
                      <span className={s.nivel === 'BAJO' ? 'text-emerald-700' : 'text-amber-700'}>
                        {s.nivel}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono font-bold text-sky-700 whitespace-nowrap">
                      {s.ubicacion_id}
                    </td>
                    {showCliente && (
                      <td className="max-w-[150px] truncate px-3 py-2 text-slate-700">
                        {s.cliente_nombre}
                      </td>
                    )}
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {s.codigo}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{s.almacen_estado}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {s.disponible} {s.um}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatearVolumen(s.volumen_unitario)} m³
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSlot(s);
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          activo
                            ? 'bg-sky-600 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {activo ? 'Seleccionada' : 'Elegir'}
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
  );
}
