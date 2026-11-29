import { useMemo, useState } from 'react';
import { Download, Lock } from 'lucide-react';
import { exportToCsv } from '../lib/security';
import { calcularVolumenTotal, formatearVolumen } from '../lib/volumen';
import {
  compararUbicacionesPorNivel,
  inferirNivelUbicacion,
  obtenerFechaHoy,
} from '../services/wmsStore';
import type { NivelUbicacion, WmsDatabase } from '../types/wms';

interface InventarioUbicacionesModuleProps {
  db: WmsDatabase;
}

interface FilaStock {
  key: string;
  ubicacionId: string;
  bodega: string;
  tipo: string;
  nivel: NivelUbicacion;
  bloqueada: boolean;
  vacia: boolean;
  clienteNombre: string;
  codigo: string;
  codAdic: string;
  descripcion: string;
  um: string;
  estado: string;
  cantidad: number;
  volumenUnitario: number;
  volumenTotal: number;
}

export function InventarioUbicacionesModule({ db }: InventarioUbicacionesModuleProps) {
  const [fBodega, setFBodega] = useState('TODAS');
  const [fCliente, setFCliente] = useState('TODOS');
  const [fNivel, setFNivel] = useState<'TODOS' | NivelUbicacion>('TODOS');
  const [fEstado, setFEstado] = useState<'TODAS' | 'OCUPADAS' | 'VACIAS' | 'BLOQUEADAS'>('TODAS');
  const [buscar, setBuscar] = useState('');

  const filas = useMemo<FilaStock[]>(() => {
    const q = buscar.trim().toLowerCase();
    const resultado: FilaStock[] = [];

    const ubisOrdenadas = [...db.ubicaciones]
      .filter((u) => fBodega === 'TODAS' || u.bodega === fBodega)
      .filter((u) => fNivel === 'TODOS' || inferirNivelUbicacion(u) === fNivel)
      .filter((u) => fEstado !== 'BLOQUEADAS' || Boolean(u.bloqueada))
      .sort(compararUbicacionesPorNivel);

    ubisOrdenadas.forEach((u) => {
      const nivel = inferirNivelUbicacion(u);
      const bloqueada = Boolean(u.bloqueada);
      const items = db.inventario.filter(
        (i) =>
          i.ubicacion_id === u.id &&
          i.cantidad > 0 &&
          (fCliente === 'TODOS' || i.cliente_id === fCliente)
      );

      if (items.length === 0) {
        if (fCliente !== 'TODOS') return;
        if (fEstado === 'OCUPADAS') return;
        if (q && !`${u.id} ${u.bodega} ${nivel}`.toLowerCase().includes(q)) return;

        resultado.push({
          key: `empty-${u.id}`,
          ubicacionId: u.id,
          bodega: u.bodega,
          tipo: u.tipo,
          nivel,
          bloqueada,
          vacia: true,
          clienteNombre: '—',
          codigo: '—',
          codAdic: '—',
          descripcion: bloqueada
            ? 'Ubicación bloqueada para operaciones'
            : 'Ubicación disponible sin carga asignada',
          um: '—',
          estado: bloqueada ? 'Bloqueada' : 'Libre',
          cantidad: 0,
          volumenUnitario: 0,
          volumenTotal: 0,
        });
      } else {
        if (fEstado === 'VACIAS') return;
        items.forEach((it) => {
          if (
            q &&
            !`${u.id} ${nivel} ${it.cliente_nombre} ${it.codigo} ${it.cod_adic} ${it.descripcion}`
              .toLowerCase()
              .includes(q)
          ) {
            return;
          }
          const vu = it.volumen_unitario || 0;
          const vt = calcularVolumenTotal(vu, it.cantidad);
          resultado.push({
            key: it.id,
            ubicacionId: u.id,
            bodega: u.bodega,
            tipo: u.tipo,
            nivel,
            bloqueada,
            vacia: false,
            clienteNombre: it.cliente_nombre,
            codigo: it.codigo,
            codAdic: it.cod_adic || '—',
            descripcion: it.descripcion,
            um: it.um,
            estado: bloqueada ? `${it.almacen_estado} (Bloqueada)` : it.almacen_estado,
            cantidad: it.cantidad,
            volumenUnitario: vu,
            volumenTotal: vt,
          });
        });
      }
    });

    return resultado;
  }, [db.ubicaciones, db.inventario, fBodega, fCliente, fNivel, fEstado, buscar]);

  const totalUnidadesVisibles = useMemo(
    () => filas.reduce((acc, f) => acc + f.cantidad, 0),
    [filas]
  );

  const totalVolumenVisible = useMemo(
    () => Number(filas.reduce((acc, f) => acc + f.volumenTotal, 0).toFixed(4)),
    [filas]
  );

  function handleExportCsv() {
    exportToCsv(
      `stock-ubicaciones-${obtenerFechaHoy()}.csv`,
      [
        'Ubicación',
        'Bodega',
        'Tipo',
        'Nivel',
        'Bloqueada',
        'Cliente',
        'Código',
        'Cód. Adic.',
        'Descripción',
        'UM',
        'Estado',
        'Stock',
        'Vol. Unit. (m3)',
        'Vol. Total (m3)',
      ],
      filas.map((f) => [
        f.ubicacionId,
        f.bodega,
        f.tipo,
        f.nivel,
        f.bloqueada ? 'SI' : 'NO',
        f.clienteNombre,
        f.codigo,
        f.codAdic,
        f.descripcion,
        f.um,
        f.estado,
        f.cantidad,
        f.volumenUnitario,
        f.volumenTotal,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Almacén — Stock por Ubicación
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Inventario consolidado ordenado por Nivel Bajo → Nivel Alto con visibilidad de ubicaciones bloqueadas y volumen ocupado (m³).
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filas.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors duration-100 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Exportar CSV</span>
        </button>
      </div>

      {/* Filtros */}
      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <select
          value={fBodega}
          onChange={(e) => setFBodega(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
        >
          <option value="TODAS">Todas las Bodegas</option>
          {db.bodegas.map((b) => (
            <option key={b.codigo} value={b.codigo}>
              {b.codigo} — {b.nombre} ({b.tipo})
            </option>
          ))}
        </select>

        <select
          value={fNivel}
          onChange={(e) => setFNivel(e.target.value as 'TODOS' | NivelUbicacion)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
        >
          <option value="TODOS">Todos los Niveles</option>
          <option value="BAJO">Solo Nivel Bajo</option>
          <option value="ALTO">Solo Nivel Alto</option>
        </select>

        <select
          value={fCliente}
          onChange={(e) => setFCliente(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
        >
          <option value="TODOS">Todos los Clientes</option>
          {db.clientes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>

        <select
          value={fEstado}
          onChange={(e) =>
            setFEstado(e.target.value as 'TODAS' | 'OCUPADAS' | 'VACIAS' | 'BLOQUEADAS')
          }
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
        >
          <option value="TODAS">Mostrar: Todas</option>
          <option value="OCUPADAS">Solo ocupadas (con stock)</option>
          <option value="VACIAS">Solo vacías</option>
          <option value="BLOQUEADAS">Solo bloqueadas</option>
        </select>

        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar ubicación, cliente o SKU..."
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
        />
      </section>

      {/* Tabla */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 text-xs text-slate-500">
          <span>
            Registros visibles: <strong className="font-mono text-slate-900">{filas.length}</strong>
          </span>
          <div className="flex items-center gap-4">
            <span>
              Stock:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {totalUnidadesVisibles.toLocaleString('es-PE')}
              </strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              Volumen ocupado:{' '}
              <strong className="font-mono tabular-nums text-sky-700">
                {formatearVolumen(totalVolumenVisible)} m³
              </strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Ubicación</th>
                <th className="px-4 py-3 font-semibold">Nivel</th>
                <th className="px-4 py-3 font-semibold">Cliente</th>
                <th className="px-4 py-3 font-semibold">Código</th>
                <th className="px-4 py-3 font-semibold">Descripción</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 text-right font-semibold">Stock</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Unit.</th>
                <th className="px-4 py-3 text-right font-semibold">Vol. Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filas.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No se encontraron ubicaciones con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                filas.map((f) => (
                  <tr
                    key={f.key}
                    className={
                      f.bloqueada
                        ? 'bg-red-50/40 text-slate-500'
                        : f.vacia
                          ? 'text-slate-400'
                          : 'transition-colors duration-100 hover:bg-slate-50/80'
                    }
                  >
                    <td
                      className={`px-4 py-3 font-mono font-bold whitespace-nowrap ${
                        f.bloqueada
                          ? 'text-red-700'
                          : f.vacia
                            ? 'text-slate-500'
                            : 'text-sky-700'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {f.bloqueada && <Lock className="h-3 w-3 text-red-600" />}
                        <span>{f.ubicacionId}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold whitespace-nowrap">
                      <span className={f.nivel === 'BAJO' ? 'text-emerald-700' : 'text-amber-700'}>
                        {f.nivel === 'BAJO' ? 'BAJO' : 'ALTO'}
                      </span>
                    </td>
                    <td className="max-w-[160px] truncate px-4 py-3 font-medium text-slate-800">
                      {f.clienteNombre}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{f.codigo}</div>
                      {!f.vacia && f.codAdic !== '—' && (
                        <div className="font-mono text-[11px] text-slate-400">{f.codAdic}</div>
                      )}
                    </td>
                    <td className={`px-4 py-3 ${f.vacia ? 'italic' : 'text-slate-700'}`}>
                      {f.descripcion}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={
                          f.bloqueada
                            ? 'font-semibold text-red-600'
                            : f.vacia
                              ? 'text-slate-400'
                              : f.estado === 'Disponible'
                                ? 'font-semibold text-emerald-700'
                                : 'font-semibold text-amber-700'
                        }
                      >
                        {f.estado}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {f.vacia ? '0' : `${f.cantidad.toLocaleString('es-PE')} ${f.um}`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {f.vacia ? '—' : `${formatearVolumen(f.volumenUnitario)} m³`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-sky-700 whitespace-nowrap">
                      {f.vacia ? '0.0000 m³' : `${formatearVolumen(f.volumenTotal)} m³`}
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
