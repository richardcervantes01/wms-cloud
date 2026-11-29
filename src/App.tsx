import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowRightLeft,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  Flame,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  PackagePlus,
  Settings,
  Truck,
  X,
} from 'lucide-react';
import { auth, extraerMensajeError } from './lib/firebase';
import {
  actualizarConteoInventarioFirestore,
  actualizarUbicacionFirestore,
  actualizarUsuarioFirestore,
  agregarAlmacenEstadoFirestore,
  agregarClienteFirestore,
  agregarTransporteFirestore,
  agregarUbicacionFirestore,
  anularOrdenInventarioFirestore,
  anularPedidoFirestore,
  aplicarAjusteInventarioFirestore,
  asegurarPerfilUsuario,
  confirmarDespachoMasivoFirestore,
  confirmarTrasladoFirestore,
  crearBodegaFirestore,
  crearOrdenInventarioFirestore,
  crearPedidoFirestore,
  crearUsuarioConAccesoFirestore,
  crearWmsDatabaseVacio,
  eliminarBodegaFirestore,
  eliminarClienteFirestore,
  eliminarProductoFirestore,
  eliminarTransporteFirestore,
  eliminarUbicacionFirestore,
  eliminarUsuarioFirestore,
  guardarProductoFirestore,
  importarProductosFirestore,
  importarUbicacionesFirestore,
  registrarRecepcionFirestore,
  sembrarAlmacenSiVacio,
  suscribirWmsEnVivo,
  type NuevoUsuarioPayload,
} from './services/firebaseWms';
import { ConfiguracionModule } from './components/ConfiguracionModule';
import { DashboardModule } from './components/DashboardModule';
import { DespachoModule, type DespachoPayload } from './components/DespachoModule';
import {
  InventariosModule,
  type NuevaOrdenInventarioPayload,
} from './components/InventariosModule';
import { InventarioUbicacionesModule } from './components/InventarioUbicacionesModule';
import { KardexModule } from './components/KardexModule';
import { LoginCover } from './components/LoginCover';
import { MapaCalorModule } from './components/MapaCalorModule';
import { PedidosModule, type NuevoPedidoPayload } from './components/PedidosModule';
import { RecepcionModule, type RecepcionPayload } from './components/RecepcionModule';
import { TrasladosModule, type TrasladoPayload } from './components/TrasladosModule';
import { ToastContainer } from './components/ui/ToastContainer';
import type {
  AlmacenEstado,
  Bodega,
  Cliente,
  ModuloActivo,
  NivelUbicacion,
  Producto,
  SesionUsuario,
  SubtabConfig,
  TareaInventarioLinea,
  ToastMessage,
  Transporte,
  Ubicacion,
  UsuarioWMS,
  WmsDatabase,
} from './types/wms';

const MODULO_META: Record<ModuloActivo, { grupo: string; titulo: string }> = {
  dashboard: { grupo: 'Almacén Unificado', titulo: 'Resumen Ejecutivo' },
  recepcion: { grupo: 'Operaciones', titulo: 'Recepción de Mercadería' },
  pedidos: { grupo: 'Operaciones', titulo: 'Pedidos y Picking' },
  despacho: { grupo: 'Operaciones', titulo: 'Despacho y Salidas' },
  traslados: { grupo: 'Operaciones', titulo: 'Traslados Internos' },
  inventarios: { grupo: 'Inventario', titulo: 'Inventarios y Conteos' },
  ubicaciones: { grupo: 'Inventario', titulo: 'Stock por Ubicación' },
  mapa: { grupo: 'Inventario', titulo: 'Mapa de Calor' },
  kardex: { grupo: 'Inventario', titulo: 'Kardex de Movimientos' },
  configuracion: { grupo: 'Administración', titulo: 'Configuración y Maestros' },
};

function obtenerIniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/);
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0] ?? ''}${partes[1][0] ?? ''}`.toUpperCase();
}

export default function App() {
  const [db, setDb] = useState<WmsDatabase>(() => crearWmsDatabaseVacio());
  const [sesion, setSesion] = useState<SesionUsuario | null>(null);
  const [authCargando, setAuthCargando] = useState(true);
  const [authError, setAuthError] = useState('');
  const [modulo, setModulo] = useState<ModuloActivo>('dashboard');
  const [subtabConfig, setSubtabConfig] = useState<SubtabConfig>('productos');
  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((mensaje: string, tipo: ToastMessage['tipo'] = 'success') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, mensaje, tipo }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // =========================================================
  // 1. OBSERVADOR DE SESIÓN FIREBASE AUTH (GOOGLE LOGIN)
  // =========================================================
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;

      if (!firebaseUser) {
        setSesion(null);
        setDb(crearWmsDatabaseVacio());
        setAuthCargando(false);
        return;
      }

      try {
        const perfil = await asegurarPerfilUsuario(firebaseUser);
        if (!active) return;
        setAuthError('');
        setSesion(perfil);
        setAuthCargando(false);

        // Si es el primer arranque de un Admin/Supervisor, sembrar catálogo inicial del almacén
        const sembro = await sembrarAlmacenSiVacio(perfil);
        if (active && sembro) {
          notify('Almacén inicial configurado en Firebase y listo para operar en vivo.', 'info');
        }
      } catch (err: unknown) {
        await signOut(auth).catch(() => {});
        if (active) {
          setAuthError(extraerMensajeError(err, 'No se pudo validar tu perfil en Firebase.'));
          setSesion(null);
          setAuthCargando(false);
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [notify]);

  // =========================================================
  // 2. SUSCRIPCIÓN EN TIEMPO REAL MULTIUSUARIO (SOLO AUTENTICADO)
  // =========================================================
  useEffect(() => {
    if (!sesion) return;

    const unsub = suscribirWmsEnVivo(
      (estadoVivo) => {
        setDb(estadoVivo);
      },
      (err) => {
        notify(extraerMensajeError(err, 'Error sincronizando datos con Firebase.'), 'error');
      }
    );

    return () => {
      unsub();
    };
  }, [sesion?.id, notify]);

  // Mantener rol/estado del usuario conectado sincronizado en vivo si un Admin lo edita
  useEffect(() => {
    if (!sesion) return;
    const perfilVivo = db.usuarios.find((u) => u.id === sesion.id);
    if (!perfilVivo) return;

    if (!perfilVivo.activo) {
      signOut(auth).catch(() => {});
      setSesion(null);
      setAuthError('Tu cuenta fue desactivada por un administrador.');
      return;
    }

    if (
      perfilVivo.rol !== sesion.rol ||
      perfilVivo.nombre !== sesion.nombre ||
      perfilVivo.usuario !== sesion.usuario
    ) {
      setSesion((prev) =>
        prev
          ? {
              ...prev,
              rol: perfilVivo.rol,
              nombre: perfilVivo.nombre,
              usuario: perfilVivo.usuario,
            }
          : null
      );
    }
  }, [db.usuarios, sesion]);

  async function handleLogout() {
    await signOut(auth).catch(() => {});
    setSesion(null);
    setDb(crearWmsDatabaseVacio());
    setModulo('dashboard');
    setMenuMovilAbierto(false);
  }

  // =========================================================
  // HANDLERS DE NEGOCIO (TRANSACCIONES FIRESTORE EN VIVO)
  // =========================================================
  async function handleConfirmarRecepcion(payload: RecepcionPayload) {
    if (!sesion) return;
    const ubicacionBloqueada = payload.lineas.find((l) => {
      const u = db.ubicaciones.find((x) => x.id === l.ubicacion_id);
      return u?.bloqueada;
    });
    if (ubicacionBloqueada) {
      notify(
        `La ubicación ${ubicacionBloqueada.ubicacion_id} está bloqueada y no admite ingresos.`,
        'error'
      );
      return;
    }

    try {
      const ordenStr = await registrarRecepcionFirestore(db, payload, sesion.id);
      notify(`Ingreso ${ordenStr} registrado en vivo en inventario y Kardex.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo registrar la recepción.'), 'error');
    }
  }

  async function handleCrearPedido(payload: NuevoPedidoPayload) {
    if (!sesion) return;
    try {
      const ordenStr = await crearPedidoFirestore(payload, sesion.id);
      notify(`Pedido ${ordenStr} creado en vivo y listo para despacho.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo crear el pedido.'), 'error');
    }
  }

  async function handleAnularPedido(pedidoId: string) {
    try {
      await anularPedidoFirestore(pedidoId);
      notify('Pedido anulado y reserva liberada.', 'info');
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo anular el pedido.'), 'error');
    }
  }

  async function handleConfirmarDespachoMasivo(payloads: DespachoPayload[]) {
    if (!sesion || payloads.length === 0) return;
    try {
      const { despachosOk, ultimaOrden, errores } = await confirmarDespachoMasivoFirestore(
        db,
        payloads,
        sesion.id
      );

      errores.forEach((msg) => notify(msg, 'error'));

      if (despachosOk > 0) {
        notify(
          despachosOk === 1
            ? `Despacho ${ultimaOrden} confirmado. Stock descargado y registrado en Kardex.`
            : `${despachosOk} despachos confirmados. Stock descargado en Kardex.`
        );
      }
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo confirmar el despacho.'), 'error');
    }
  }

  async function handleConfirmarDespacho(payload: DespachoPayload) {
    await handleConfirmarDespachoMasivo([payload]);
  }

  async function handleConfirmarTraslado(payload: TrasladoPayload) {
    if (!sesion || payload.lineas.length === 0) return;
    try {
      const ordenTraslado = await confirmarTrasladoFirestore(db, payload, sesion.id);
      notify(
        `Traslado ${ordenTraslado} completado en vivo (${payload.lineas.length} ${
          payload.lineas.length === 1 ? 'línea' : 'líneas'
        }).`
      );
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo confirmar el traslado.'), 'error');
    }
  }

  // =========================================================
  // HANDLERS DE INVENTARIOS Y CONTEOS CÍCLICOS
  // =========================================================
  async function handleCrearOrdenInventario(payload: NuevaOrdenInventarioPayload) {
    if (!sesion || (sesion.rol !== 'Administrador' && sesion.rol !== 'Supervisor')) {
      notify('Solo Administradores o Supervisores pueden designar inventarios.', 'error');
      return;
    }

    try {
      const codigo = await crearOrdenInventarioFirestore(payload, sesion);
      notify(`Inventario ${codigo} designado en vivo a ${payload.operarioNombre}.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo crear la orden de inventario.'), 'error');
    }
  }

  async function handleActualizarConteoInventario(
    ordenId: string,
    items: TareaInventarioLinea[],
    finalizar: boolean
  ) {
    try {
      await actualizarConteoInventarioFirestore(ordenId, items, finalizar);
      notify(
        finalizar
          ? 'Conteo físico finalizado correctamente.'
          : 'Avance de conteo guardado en la nube.'
      );
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo guardar el conteo.'), 'error');
    }
  }

  async function handleAnularOrdenInventario(ordenId: string) {
    if (!sesion || (sesion.rol !== 'Administrador' && sesion.rol !== 'Supervisor')) {
      notify('No tienes permisos para anular órdenes de inventario.', 'error');
      return;
    }

    try {
      await anularOrdenInventarioFirestore(ordenId);
      notify('Orden de inventario anulada.', 'info');
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo anular la orden de inventario.'), 'error');
    }
  }

  async function handleAplicarAjusteInventario(ordenId: string) {
    if (!sesion || (sesion.rol !== 'Administrador' && sesion.rol !== 'Supervisor')) {
      notify('Solo Administradores o Supervisores pueden aplicar ajustes de stock.', 'error');
      return;
    }

    const orden = db.ordenesInventario.find((o) => o.id === ordenId);
    if (!orden || orden.estado !== 'COMPLETADO' || orden.ajuste_aplicado) return;

    try {
      await aplicarAjusteInventarioFirestore(db, orden, sesion.id);
      notify(`Ajustes de ${orden.codigo} aplicados al inventario y registrados en Kardex.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudieron aplicar los ajustes.'), 'error');
    }
  }

  // =========================================================
  // HANDLERS DE MAESTROS (CONFIGURACIÓN)
  // =========================================================
  async function handleSaveProducto(prod: Producto) {
    if (!sesion) return;
    try {
      const eraEdicion = await guardarProductoFirestore(db, prod, sesion.id);
      notify(eraEdicion ? `SKU ${prod.codigo} actualizado.` : `SKU ${prod.codigo} registrado.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo guardar el SKU.'), 'error');
    }
  }

  async function handleImportProductos(productosNuevos: Producto[]) {
    if (!sesion || productosNuevos.length === 0) return;
    try {
      await importarProductosFirestore(db, productosNuevos, sesion.id);
      notify(`${productosNuevos.length} SKUs importados al maestro de productos.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudieron importar los productos.'), 'error');
    }
  }

  async function handleDeleteProducto(codigo: string) {
    if (db.inventario.some((i) => i.codigo === codigo && i.cantidad > 0)) {
      notify(`No se puede eliminar ${codigo} porque mantiene stock activo en almacén.`, 'error');
      return;
    }
    try {
      await eliminarProductoFirestore(codigo);
      notify(`Producto ${codigo} eliminado.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar el producto.'), 'error');
    }
  }

  async function handleCrearBodega(bodega: Bodega, ubicacionesNuevas: Ubicacion[]) {
    if (!sesion) return;
    try {
      await crearBodegaFirestore(bodega, ubicacionesNuevas, sesion.id);
      notify(`Bodega ${bodega.codigo} creada con ${ubicacionesNuevas.length} ubicaciones.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo crear la bodega.'), 'error');
    }
  }

  async function handleDeleteBodega(codigo: string) {
    if (db.inventario.some((i) => i.ubicacion_id.startsWith(`${codigo}-`) && i.cantidad > 0)) {
      notify(`La bodega ${codigo} tiene mercadería alojada y no puede eliminarse.`, 'error');
      return;
    }
    try {
      await eliminarBodegaFirestore(db, codigo);
      notify(`Bodega ${codigo} eliminada.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar la bodega.'), 'error');
    }
  }

  async function handleAgregarUbicacion(ubicacion: Ubicacion) {
    try {
      await agregarUbicacionFirestore(ubicacion);
      notify(`Ubicación ${ubicacion.id} (${ubicacion.nivel}) agregada.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo agregar la ubicación.'), 'error');
    }
  }

  async function handleUpdateUbicacion(
    ubiId: string,
    patch: { nivel?: NivelUbicacion; bloqueada?: boolean }
  ) {
    try {
      await actualizarUbicacionFirestore(ubiId, patch);
      if (patch.bloqueada !== undefined) {
        notify(
          patch.bloqueada
            ? `Ubicación ${ubiId} bloqueada para operaciones.`
            : `Ubicación ${ubiId} desbloqueada.`,
          'info'
        );
      } else if (patch.nivel) {
        notify(`Ubicación ${ubiId} actualizada a Nivel ${patch.nivel}.`, 'info');
      }
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo actualizar la ubicación.'), 'error');
    }
  }

  async function handleImportUbicaciones(bodegasNuevas: Bodega[], ubicacionesNuevas: Ubicacion[]) {
    if (!sesion || ubicacionesNuevas.length === 0) return;
    try {
      await importarUbicacionesFirestore(db, bodegasNuevas, ubicacionesNuevas, sesion.id);
      notify(`${ubicacionesNuevas.length} ubicaciones importadas al maestro.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudieron importar las ubicaciones.'), 'error');
    }
  }

  async function handleDeleteUbicacion(ubiId: string) {
    if (db.inventario.some((i) => i.ubicacion_id === ubiId && i.cantidad > 0)) {
      notify(`La ubicación ${ubiId} tiene stock asignado.`, 'error');
      return;
    }
    try {
      await eliminarUbicacionFirestore(ubiId);
      notify(`Ubicación ${ubiId} eliminada.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar la ubicación.'), 'error');
    }
  }

  async function handleAddAlmacenEstado(estado: AlmacenEstado) {
    if (!sesion) return;
    try {
      await agregarAlmacenEstadoFirestore(estado, sesion.id);
      notify(`Estado "${estado.nombre}" agregado.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo guardar el estado de almacén.'), 'error');
    }
  }

  async function handleAddCliente(cliente: Cliente) {
    if (!sesion) return;
    try {
      await agregarClienteFirestore(cliente, sesion.id);
      notify(`Cliente "${cliente.nombre}" registrado en el almacén.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo registrar el cliente.'), 'error');
    }
  }

  async function handleDeleteCliente(id: string) {
    if (db.inventario.some((i) => i.cliente_id === id && i.cantidad > 0)) {
      notify('No se puede eliminar un cliente con stock activo en el almacén.', 'error');
      return;
    }
    try {
      await eliminarClienteFirestore(id);
      notify('Cliente eliminado.');
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar el cliente.'), 'error');
    }
  }

  async function handleAddTransporte(transporte: Transporte) {
    if (!sesion) return;
    try {
      await agregarTransporteFirestore(transporte, sesion.id);
      notify(`Unidad ${transporte.placa} agregada.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo agregar la unidad.'), 'error');
    }
  }

  async function handleDeleteTransporte(id: string) {
    try {
      await eliminarTransporteFirestore(id);
      notify('Unidad eliminada.');
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar la unidad.'), 'error');
    }
  }

  async function handleCrearUsuario(payload: NuevoUsuarioPayload): Promise<boolean> {
    if (!sesion) return false;
    try {
      const creado = await crearUsuarioConAccesoFirestore(payload, sesion.id);
      notify(`Usuario "${creado.usuario}" creado con rol ${creado.rol} y acceso inmediato.`);
      return true;
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo crear el usuario.'), 'error');
      return false;
    }
  }

  async function handleSaveUsuario(usuario: UsuarioWMS, _isEdit: boolean) {
    if (!sesion) return;
    try {
      await actualizarUsuarioFirestore(usuario, sesion.id);
      notify(`Usuario "${usuario.usuario}" actualizado a ${usuario.rol}.`);
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo actualizar el usuario.'), 'error');
    }
  }

  async function handleToggleUsuario(id: string) {
    if (!sesion) return;
    const objetivo = db.usuarios.find((u) => u.id === id);
    if (!objetivo) return;
    try {
      await actualizarUsuarioFirestore({ ...objetivo, activo: !objetivo.activo }, sesion.id);
      notify(
        objetivo.activo
          ? `Cuenta "${objetivo.usuario}" desactivada.`
          : `Cuenta "${objetivo.usuario}" reactivada.`
      );
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo cambiar el estado del usuario.'), 'error');
    }
  }

  async function handleDeleteUsuario(id: string) {
    if (!sesion) return;
    try {
      await eliminarUsuarioFirestore(id, sesion.id);
      notify('Usuario eliminado.');
    } catch (err: unknown) {
      notify(extraerMensajeError(err, 'No se pudo eliminar el usuario.'), 'error');
    }
  }

  // =========================================================
  // RENDER: CARGA INICIAL / PORTADA GOOGLE / WORKSPACE EN VIVO
  // =========================================================
  if (authCargando) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1220] text-slate-200">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
          <p className="font-display text-xs font-medium tracking-wide text-slate-400">
            Conectando con WMS Cloud...
          </p>
        </div>
      </div>
    );
  }

  if (!sesion) {
    return (
      <>
        <LoginCover
          externalError={authError}
          onLoginSuccess={(s) => {
            setAuthError('');
            setSesion(s);
            notify(`Bienvenido, ${s.nombre}.`);
          }}
        />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  const navSecciones: Array<{
    titulo: string;
    items: Array<{ id: ModuloActivo; label: string; icon: typeof LayoutDashboard }>;
  }> = [
    {
      titulo: 'Dirección',
      items: [{ id: 'dashboard', label: 'Resumen Ejecutivo', icon: LayoutDashboard }],
    },
    {
      titulo: 'Operaciones',
      items: [
        { id: 'recepcion', label: 'Recepción', icon: PackagePlus },
        { id: 'pedidos', label: 'Pedidos', icon: ClipboardCheck },
        { id: 'despacho', label: 'Despacho', icon: Truck },
        { id: 'traslados', label: 'Traslados', icon: ArrowRightLeft },
      ],
    },
    {
      titulo: 'Inventario',
      items: [
        { id: 'inventarios', label: 'Inventarios', icon: ClipboardList },
        { id: 'ubicaciones', label: 'Stock Ubicaciones', icon: LayoutGrid },
        { id: 'mapa', label: 'Mapa de Calor', icon: Flame },
        { id: 'kardex', label: 'Kardex', icon: FileSpreadsheet },
      ],
    },
    {
      titulo: 'Sistema',
      items: [{ id: 'configuracion', label: 'Configuración', icon: Settings }],
    },
  ];

  const metaActual = MODULO_META[modulo];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* ==================== SIDEBAR EJECUTIVO (ESCRITORIO) ==================== */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0B1220] text-slate-300 lg:flex">
        <div>
          <div className="flex h-16 items-center gap-3 border-b border-slate-800/90 px-6">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-sky-400">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M12 3L4 7.5v9L12 21l8-4.5v-9L12 3z" />
                <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
              </svg>
            </div>
            <button
              type="button"
              onClick={() => setModulo('dashboard')}
              className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap"
            >
              WMS Cloud
            </button>
          </div>

          <nav className="space-y-6 px-3.5 py-6">
            {navSecciones.map((sec) => (
              <div key={sec.titulo}>
                <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-500">
                  {sec.titulo}
                </p>
                <div className="space-y-1">
                  {sec.items.map((item) => {
                    const Icon = item.icon;
                    const activo = modulo === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setModulo(item.id)}
                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          activo
                            ? 'bg-slate-800/90 font-semibold text-white'
                            : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${activo ? 'text-sky-400' : 'text-slate-500'}`}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        <div className="border-t border-slate-800/90 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 font-display text-xs font-bold text-white">
                {obtenerIniciales(sesion.nombre)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">{sesion.nombre}</p>
                <p className="truncate text-[11px] text-slate-400">{sesion.rol}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* ==================== DRAWER MÓVIL ==================== */}
      {menuMovilAbierto && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMenuMovilAbierto(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col justify-between bg-[#0B1220] text-slate-200 shadow-2xl">
            <div>
              <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
                <span className="font-display text-base font-bold text-white">WMS Cloud</span>
                <button
                  type="button"
                  onClick={() => setMenuMovilAbierto(false)}
                  aria-label="Cerrar menú"
                  className="rounded-lg p-1.5 text-slate-400 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-5 px-3 py-5">
                {navSecciones.map((sec) => (
                  <div key={sec.titulo}>
                    <p className="mb-1.5 px-3 text-[11px] font-semibold text-slate-500">
                      {sec.titulo}
                    </p>
                    <div className="space-y-1">
                      {sec.items.map((item) => {
                        const Icon = item.icon;
                        const activo = modulo === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setModulo(item.id);
                              setMenuMovilAbierto(false);
                            }}
                            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium ${
                              activo ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
            </div>
            <div className="border-t border-slate-800 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== CONTENIDO PRINCIPAL ==================== */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuMovilAbierto(true)}
              aria-label="Abrir navegación"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="hidden font-medium text-slate-400 sm:inline">
                {metaActual.grupo}
              </span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-display text-sm font-bold text-slate-900">
                {metaActual.titulo}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {modulo !== 'recepcion' && (
              <button
                type="button"
                onClick={() => setModulo('recepcion')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 whitespace-nowrap"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Nueva Recepción</span>
                <span className="sm:hidden">Recepción</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 lg:p-8">
          {modulo === 'dashboard' && (
            <DashboardModule db={db} sesion={sesion} onNavigate={setModulo} />
          )}

          {modulo === 'recepcion' && (
            <RecepcionModule
              db={db}
              onConfirmarRecepcion={handleConfirmarRecepcion}
              onNotify={notify}
            />
          )}

          {modulo === 'pedidos' && (
            <PedidosModule
              db={db}
              onCrearPedido={handleCrearPedido}
              onAnularPedido={handleAnularPedido}
              onNavigate={setModulo}
              onNotify={notify}
            />
          )}

          {modulo === 'despacho' && (
            <DespachoModule
              db={db}
              onConfirmarDespacho={handleConfirmarDespacho}
              onConfirmarDespachoMasivo={handleConfirmarDespachoMasivo}
              onNavigate={setModulo}
              onNotify={notify}
            />
          )}

          {modulo === 'traslados' && (
            <TrasladosModule
              db={db}
              onConfirmarTraslado={handleConfirmarTraslado}
              onNotify={notify}
            />
          )}

          {modulo === 'inventarios' && (
            <InventariosModule
              db={db}
              sesion={sesion}
              onCrearOrdenInventario={handleCrearOrdenInventario}
              onActualizarConteo={handleActualizarConteoInventario}
              onAnularOrdenInventario={handleAnularOrdenInventario}
              onAplicarAjusteInventario={handleAplicarAjusteInventario}
              onIrAUsuarios={() => {
                setSubtabConfig('usuarios');
                setModulo('configuracion');
              }}
              onNotify={notify}
            />
          )}

          {modulo === 'ubicaciones' && <InventarioUbicacionesModule db={db} />}

          {modulo === 'mapa' && <MapaCalorModule db={db} />}

          {modulo === 'kardex' && <KardexModule db={db} />}

          {modulo === 'configuracion' && (
            <ConfiguracionModule
              db={db}
              sesion={sesion}
              subtab={subtabConfig}
              onChangeSubtab={setSubtabConfig}
              onSaveProducto={handleSaveProducto}
              onImportProductos={handleImportProductos}
              onDeleteProducto={handleDeleteProducto}
              onCrearBodega={handleCrearBodega}
              onDeleteBodega={handleDeleteBodega}
              onAgregarUbicacion={handleAgregarUbicacion}
              onUpdateUbicacion={handleUpdateUbicacion}
              onImportUbicaciones={handleImportUbicaciones}
              onDeleteUbicacion={handleDeleteUbicacion}
              onAddAlmacenEstado={handleAddAlmacenEstado}
              onAddCliente={handleAddCliente}
              onDeleteCliente={handleDeleteCliente}
              onAddTransporte={handleAddTransporte}
              onDeleteTransporte={handleDeleteTransporte}
              onCreateUsuario={handleCrearUsuario}
              onSaveUsuario={handleSaveUsuario}
              onToggleUsuario={handleToggleUsuario}
              onDeleteUsuario={handleDeleteUsuario}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} />
    </div>
  );
}
