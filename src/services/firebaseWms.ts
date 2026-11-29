import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  crearCuentaAuthSecundaria,
  db,
  handleFirestoreError,
  normalizarUsuarioLogin,
  OperationType,
  recortarTexto,
  resolverEmailAuth,
  sanitizarId,
  WORKSPACE_ID,
} from '../lib/firebase';
import { calcularVolumenTotal, obtenerVolumenUnitario } from '../lib/volumen';
import {
  compararUbicacionesPorNivel,
  crearDatosIniciales,
  inferirNivelUbicacion,
  obtenerFechaHoy,
} from './wmsStore';
import type { DespachoPayload } from '../components/DespachoModule';
import type { NuevaOrdenInventarioPayload } from '../components/InventariosModule';
import type { NuevoPedidoPayload } from '../components/PedidosModule';
import type { RecepcionPayload } from '../components/RecepcionModule';
import type { TrasladoPayload } from '../components/TrasladosModule';
import type {
  AlmacenEstado,
  Bodega,
  Cliente,
  InventarioItem,
  KardexMovimiento,
  NivelUbicacion,
  OrdenInventario,
  Pedido,
  Producto,
  RolUsuario,
  SesionUsuario,
  TareaInventarioLinea,
  Transporte,
  Ubicacion,
  UsuarioWMS,
  WmsDatabase,
} from '../types/wms';

interface TimestampLike {
  toMillis?: () => number;
}

function getMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as TimestampLike).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

function crearIdUnico(prefix: string, idx = 0): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return sanitizarId(`${prefix}-${Date.now()}-${idx}-${rand}`, prefix);
}

function crearInventarioDocId(
  ubicacionId: string,
  clienteId: string,
  codigo: string,
  um: string,
  almacenEstado: string
): string {
  const raw = `inv_${ubicacionId}_${clienteId}_${codigo}_${um}_${almacenEstado}`;
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_\-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || crearIdUnico('inv');
}

export function crearWmsDatabaseVacio(): WmsDatabase {
  return {
    correlativoRecepcion: 1,
    correlativoPedido: 1,
    correlativoDespacho: 1,
    correlativoTraslado: 1,
    correlativoInventario: 1,
    usuarios: [],
    almacenes: [],
    bodegas: [],
    ubicaciones: [],
    inventario: [],
    clientes: [],
    transportes: [],
    productos: [],
    kardex: [],
    pedidos: [],
    ordenesInventario: [],
  };
}

// ============================================================================
// AUTENTICACIÓN Y PROVISIONAMIENTO DE PERFIL DE USUARIO
// ============================================================================
export async function asegurarPerfilUsuario(firebaseUser: User): Promise<SesionUsuario> {
  const uid = sanitizarId(firebaseUser.uid, 'usr');
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const esBootAdminVerificado =
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && Boolean(firebaseUser.emailVerified);
  const esBootAdminSinVerificar =
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && !firebaseUser.emailVerified;
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const adminRef = doc(db, 'admins', uid);

  try {
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const data = snap.data() as UsuarioWMS;
      if (!data.activo && !esBootAdminVerificado) {
        throw new Error('Tu cuenta se encuentra desactivada. Contacta al administrador del almacén.');
      }

      if (esBootAdminVerificado) {
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, {
            userId: uid,
            grantedBy: uid,
            createdAt: serverTimestamp(),
          });
        }
        if (data.rol !== 'Administrador' || !data.activo) {
          await updateDoc(userRef, {
            rol: 'Administrador',
            activo: true,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (email && esBootAdminVerificado) {
        const privSnap = await getDoc(privateRef);
        if (!privSnap.exists()) {
          await setDoc(privateRef, {
            userId: uid,
            email: recortarTexto(email, 180),
            updatedAt: serverTimestamp(),
          });
        }
      }

      return {
        id: uid,
        nombre: data.nombre,
        usuario: data.usuario,
        rol: esBootAdminVerificado ? 'Administrador' : data.rol,
        modo: 'firebase',
      };
    }

    // Solo el propietario verificado puede autoinicializar el primer perfil Administrador
    if (!esBootAdminVerificado) {
      if (esBootAdminSinVerificar) {
        throw new Error(
          `Verifica primero tu correo administrador (${BOOTSTRAPPED_ADMIN_EMAIL}) desde el enlace que te envió Firebase y vuelve a ingresar.`
        );
      }
      throw new Error(
        'Esta cuenta no tiene acceso autorizado al WMS. Solicita al Administrador que cree tu usuario.'
      );
    }

    const nombreDefault = recortarTexto(
      firebaseUser.displayName || 'Administrador Principal',
      120
    );
    const usuarioDefault =
      recortarTexto(normalizarUsuarioLogin(email.split('@')[0] || 'admin'), 80) || 'admin';

    const batch = writeBatch(db);
    batch.set(userRef, {
      id: uid,
      nombre: nombreDefault,
      usuario: usuarioDefault,
      rol: 'Administrador',
      activo: true,
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (email) {
      batch.set(privateRef, {
        userId: uid,
        email: recortarTexto(email, 180),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(adminRef, {
      userId: uid,
      grantedBy: uid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: uid,
      nombre: nombreDefault,
      usuario: usuarioDefault,
      rol: 'Administrador',
      modo: 'firebase',
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('desactivada') ||
        error.message.includes('no tiene acceso autorizado') ||
        error.message.includes('Verifica primero tu correo'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

// ============================================================================
// SEMBRADO INICIAL DEL ALMACÉN (UNA SOLA VEZ SI FIRESTORE ESTÁ VACÍO)
// ============================================================================
export async function sembrarAlmacenSiVacio(sesion: SesionUsuario): Promise<boolean> {
  if (sesion.rol !== 'Administrador' && sesion.rol !== 'Supervisor') {
    return false;
  }

  const countersRef = doc(db, 'meta', 'counters');
  try {
    const snap = await getDoc(countersRef);
    if (snap.exists()) return false;

    const demo = crearDatosIniciales();
    const batch = writeBatch(db);

    demo.almacenes.forEach((a) => {
      const id = sanitizarId(a.id, 'est');
      batch.set(doc(db, 'almacenes', id), {
        id,
        codigo: recortarTexto(a.codigo, 32),
        nombre: recortarTexto(a.nombre, 100),
        permite_despacho: Boolean(a.permite_despacho),
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
      });
    });

    demo.clientes.forEach((c) => {
      const id = sanitizarId(c.id, 'cli');
      batch.set(doc(db, 'clientes', id), {
        id,
        ruc: recortarTexto(c.ruc, 32),
        nombre: recortarTexto(c.nombre, 140),
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
      });
    });

    demo.transportes.forEach((t) => {
      const id = sanitizarId(t.id, 'tra');
      batch.set(doc(db, 'transportes', id), {
        id,
        placa: recortarTexto(t.placa, 24),
        tipo: recortarTexto(t.tipo, 80),
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
      });
    });

    demo.bodegas.forEach((b) => {
      const codigo = sanitizarId(b.codigo, 'BOD');
      batch.set(doc(db, 'bodegas', codigo), {
        codigo,
        nombre: recortarTexto(b.nombre, 120),
        tipo: b.tipo,
        eje1: Math.max(1, Math.min(100, Math.round(b.eje1))),
        eje2: Math.max(1, Math.min(100, Math.round(b.eje2))),
        altura: Math.max(0, Math.min(30, Math.round(b.altura))),
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
      });
    });

    demo.ubicaciones.forEach((u) => {
      const id = sanitizarId(u.id, 'ubi');
      batch.set(doc(db, 'ubicaciones', id), {
        id,
        bodega: sanitizarId(u.bodega, 'BOD'),
        tipo: u.tipo,
        eje1: recortarTexto(u.eje1, 16),
        eje2: recortarTexto(u.eje2, 16),
        altura: u.altura ? recortarTexto(u.altura, 16) : null,
        nivel: inferirNivelUbicacion(u),
        bloqueada: Boolean(u.bloqueada),
        movimientos: Math.max(0, Math.round(u.movimientos || 0)),
        workspaceId: WORKSPACE_ID,
        updatedAt: serverTimestamp(),
      });
    });

    demo.productos.forEach((p) => {
      const codigo = sanitizarId(p.codigo, 'SKU');
      batch.set(doc(db, 'productos', codigo), {
        id: codigo,
        codigo,
        cod_adic: recortarTexto(p.cod_adic, 64),
        descripcion: recortarTexto(p.descripcion, 180),
        um: p.um,
        barra: recortarTexto(p.barra, 64),
        familia: recortarTexto(p.familia, 80),
        huella_unidad: {
          alto: Math.max(0, Number(p.huella_unidad.alto) || 0),
          ancho: Math.max(0, Number(p.huella_unidad.ancho) || 0),
          largo: Math.max(0, Number(p.huella_unidad.largo) || 0),
          peso: Math.max(0, Number(p.huella_unidad.peso) || 0),
          m3: Math.max(0, Number(p.huella_unidad.m3) || 0),
        },
        huella_caja: {
          alto: Math.max(0, Number(p.huella_caja.alto) || 0),
          ancho: Math.max(0, Number(p.huella_caja.ancho) || 0),
          largo: Math.max(0, Number(p.huella_caja.largo) || 0),
          peso: Math.max(0, Number(p.huella_caja.peso) || 0),
          m3: Math.max(0, Number(p.huella_caja.m3) || 0),
          und: Math.max(1, Math.round(Number(p.huella_caja.und) || 1)),
        },
        workspaceId: WORKSPACE_ID,
        updatedAt: serverTimestamp(),
      });
    });

    demo.inventario.forEach((inv) => {
      const id = sanitizarId(inv.id, 'inv');
      batch.set(doc(db, 'inventario', id), {
        id,
        ubicacion_id: sanitizarId(inv.ubicacion_id, 'ubi'),
        cliente_id: sanitizarId(inv.cliente_id, 'cli'),
        cliente_nombre: recortarTexto(inv.cliente_nombre, 140),
        codigo: recortarTexto(inv.codigo, 64),
        cod_adic: recortarTexto(inv.cod_adic, 64),
        descripcion: recortarTexto(inv.descripcion, 180),
        um: recortarTexto(inv.um, 16),
        almacen_estado: recortarTexto(inv.almacen_estado, 80),
        cantidad: Math.max(0, Number(inv.cantidad) || 0),
        volumen_unitario: Math.max(0, Number(inv.volumen_unitario) || 0),
        volumen_total: Math.max(0, Number(inv.volumen_total) || 0),
        workspaceId: WORKSPACE_ID,
        updatedBy: sesion.id,
        updatedAt: serverTimestamp(),
      });
    });

    demo.kardex.forEach((k) => {
      const id = sanitizarId(k.id, 'k');
      batch.set(doc(db, 'kardex', id), {
        id,
        fecha: recortarTexto(k.fecha, 16),
        tipo_movimiento: k.tipo_movimiento,
        orden: recortarTexto(k.orden, 40),
        guia: recortarTexto(k.guia, 64),
        cliente_id: recortarTexto(k.cliente_id, 128),
        cliente_nombre: recortarTexto(k.cliente_nombre, 140),
        transporte: recortarTexto(k.transporte, 100),
        ubicacion_id: recortarTexto(k.ubicacion_id, 64),
        ubicacion_origen: k.ubicacion_origen ? recortarTexto(k.ubicacion_origen, 64) : null,
        codigo: recortarTexto(k.codigo, 64),
        cod_adic: recortarTexto(k.cod_adic, 64),
        descripcion: recortarTexto(k.descripcion, 180),
        um: recortarTexto(k.um, 16),
        almacen: recortarTexto(k.almacen, 80),
        cantidad: Math.max(0, Number(k.cantidad) || 0),
        volumen_unitario: Math.max(0, Number(k.volumen_unitario) || 0),
        volumen_total: Math.max(0, Number(k.volumen_total) || 0),
        observaciones: recortarTexto(k.observaciones, 300),
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
      });
    });

    demo.pedidos.forEach((p) => {
      const id = sanitizarId(p.id, 'ped');
      batch.set(doc(db, 'pedidos', id), {
        id,
        orden: recortarTexto(p.orden, 40),
        fecha: recortarTexto(p.fecha, 16),
        cliente_id: sanitizarId(p.cliente_id, 'cli'),
        cliente_nombre: recortarTexto(p.cliente_nombre, 140),
        estado: 'PENDIENTE',
        observaciones: recortarTexto(p.observaciones, 300),
        items: p.items,
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    batch.set(countersRef, {
      correlativoRecepcion: demo.correlativoRecepcion,
      correlativoPedido: demo.correlativoPedido,
      correlativoDespacho: demo.correlativoDespacho,
      correlativoTraslado: demo.correlativoTraslado,
      correlativoInventario: demo.correlativoInventario,
      seeded: true,
      workspaceId: WORKSPACE_ID,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/counters');
  }
}

// ============================================================================
// SUSCRIPCIÓN EN TIEMPO REAL MULTIUSUARIO (ONSNAPSHOT)
// ============================================================================
export function suscribirWmsEnVivo(
  onUpdate: (dbState: WmsDatabase) => void,
  onError: (err: Error) => void
): Unsubscribe {
  let state: WmsDatabase = crearWmsDatabaseVacio();
  const emit = () => {
    onUpdate({ ...state });
  };

  const reportErr = (op: OperationType, path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const wsFilter = where('workspaceId', '==', WORKSPACE_ID);
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'meta', 'counters'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          state = {
            ...state,
            correlativoRecepcion: Number(d.correlativoRecepcion) || 1,
            correlativoPedido: Number(d.correlativoPedido) || 1,
            correlativoDespacho: Number(d.correlativoDespacho) || 1,
            correlativoTraslado: Number(d.correlativoTraslado) || 1,
            correlativoInventario: Number(d.correlativoInventario) || 1,
          };
          emit();
        }
      },
      reportErr(OperationType.GET, 'meta/counters')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users'), wsFilter),
      (snap) => {
        state = {
          ...state,
          usuarios: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                nombre: String(raw.nombre || ''),
                usuario: String(raw.usuario || ''),
                rol: raw.rol as RolUsuario,
                activo: Boolean(raw.activo),
              } satisfies UsuarioWMS;
            })
            .sort((a, b) => a.nombre.localeCompare(b.nombre)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'users')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'almacenes'), wsFilter),
      (snap) => {
        state = {
          ...state,
          almacenes: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                codigo: String(raw.codigo || ''),
                nombre: String(raw.nombre || ''),
                permite_despacho: Boolean(raw.permite_despacho),
              } satisfies AlmacenEstado;
            })
            .sort((a, b) => a.nombre.localeCompare(b.nombre)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'almacenes')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'clientes'), wsFilter),
      (snap) => {
        state = {
          ...state,
          clientes: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                ruc: String(raw.ruc || ''),
                nombre: String(raw.nombre || ''),
              } satisfies Cliente;
            })
            .sort((a, b) => a.nombre.localeCompare(b.nombre)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'clientes')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'transportes'), wsFilter),
      (snap) => {
        state = {
          ...state,
          transportes: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                placa: String(raw.placa || ''),
                tipo: String(raw.tipo || ''),
              } satisfies Transporte;
            })
            .sort((a, b) => a.placa.localeCompare(b.placa)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'transportes')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'bodegas'), wsFilter),
      (snap) => {
        state = {
          ...state,
          bodegas: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                codigo: String(raw.codigo || d.id),
                nombre: String(raw.nombre || ''),
                tipo: raw.tipo,
                eje1: Number(raw.eje1) || 1,
                eje2: Number(raw.eje2) || 1,
                altura: Number(raw.altura) || 0,
              } satisfies Bodega;
            })
            .sort((a, b) => a.codigo.localeCompare(b.codigo)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'bodegas')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'ubicaciones'), wsFilter),
      (snap) => {
        state = {
          ...state,
          ubicaciones: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                bodega: String(raw.bodega || ''),
                tipo: raw.tipo,
                eje1: String(raw.eje1 || ''),
                eje2: String(raw.eje2 || ''),
                altura: raw.altura ?? null,
                nivel: inferirNivelUbicacion({
                  tipo: raw.tipo,
                  altura: raw.altura ?? null,
                  nivel: raw.nivel,
                }),
                bloqueada: Boolean(raw.bloqueada),
                movimientos: Number(raw.movimientos) || 0,
              } satisfies Ubicacion;
            })
            .sort(compararUbicacionesPorNivel),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'ubicaciones')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'productos'), wsFilter),
      (snap) => {
        state = {
          ...state,
          productos: snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: String(raw.id || d.id),
                codigo: String(raw.codigo || d.id),
                cod_adic: String(raw.cod_adic || ''),
                descripcion: String(raw.descripcion || ''),
                um: raw.um,
                barra: String(raw.barra || ''),
                familia: String(raw.familia || ''),
                huella_unidad: {
                  alto: Number(raw.huella_unidad?.alto) || 0,
                  ancho: Number(raw.huella_unidad?.ancho) || 0,
                  largo: Number(raw.huella_unidad?.largo) || 0,
                  peso: Number(raw.huella_unidad?.peso) || 0,
                  m3: Number(raw.huella_unidad?.m3) || 0,
                },
                huella_caja: {
                  alto: Number(raw.huella_caja?.alto) || 0,
                  ancho: Number(raw.huella_caja?.ancho) || 0,
                  largo: Number(raw.huella_caja?.largo) || 0,
                  peso: Number(raw.huella_caja?.peso) || 0,
                  m3: Number(raw.huella_caja?.m3) || 0,
                  und: Math.max(1, Number(raw.huella_caja?.und) || 1),
                },
              } satisfies Producto;
            })
            .sort((a, b) => a.codigo.localeCompare(b.codigo)),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'productos')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'inventario'), wsFilter),
      (snap) => {
        state = {
          ...state,
          inventario: snap.docs
            .map((d) => {
              const raw = d.data();
              const cantidad = Number(raw.cantidad) || 0;
              const vu = Number(raw.volumen_unitario) || 0;
              return {
                id: d.id,
                ubicacion_id: String(raw.ubicacion_id || ''),
                cliente_id: String(raw.cliente_id || ''),
                cliente_nombre: String(raw.cliente_nombre || ''),
                codigo: String(raw.codigo || ''),
                cod_adic: String(raw.cod_adic || ''),
                descripcion: String(raw.descripcion || ''),
                um: String(raw.um || ''),
                almacen_estado: String(raw.almacen_estado || ''),
                cantidad,
                volumen_unitario: vu,
                volumen_total:
                  Number(raw.volumen_total) > 0
                    ? Number(raw.volumen_total)
                    : calcularVolumenTotal(vu, cantidad),
              } satisfies InventarioItem;
            })
            .filter((i) => i.cantidad > 0),
        };
        emit();
      },
      reportErr(OperationType.LIST, 'inventario')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'kardex'), wsFilter),
      (snap) => {
        const docsWithTime = snap.docs.map((d) => {
          const raw = d.data();
          const item: KardexMovimiento = {
            id: d.id,
            fecha: String(raw.fecha || ''),
            tipo_movimiento: raw.tipo_movimiento,
            orden: String(raw.orden || ''),
            guia: String(raw.guia || ''),
            cliente_id: String(raw.cliente_id || ''),
            cliente_nombre: String(raw.cliente_nombre || ''),
            transporte: String(raw.transporte || ''),
            ubicacion_id: String(raw.ubicacion_id || ''),
            ubicacion_origen: raw.ubicacion_origen ?? undefined,
            codigo: String(raw.codigo || ''),
            cod_adic: String(raw.cod_adic || ''),
            descripcion: String(raw.descripcion || ''),
            um: String(raw.um || ''),
            almacen: String(raw.almacen || ''),
            cantidad: Number(raw.cantidad) || 0,
            volumen_unitario: Number(raw.volumen_unitario) || 0,
            volumen_total: Number(raw.volumen_total) || 0,
            observaciones: String(raw.observaciones || ''),
          };
          return { item, ts: getMillis(raw.createdAt) };
        });

        docsWithTime.sort((a, b) => {
          if (b.ts !== a.ts) return b.ts - a.ts;
          if (b.item.fecha !== a.item.fecha) return b.item.fecha.localeCompare(a.item.fecha);
          return b.item.id.localeCompare(a.item.id);
        });

        state = { ...state, kardex: docsWithTime.map((x) => x.item) };
        emit();
      },
      reportErr(OperationType.LIST, 'kardex')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'pedidos'), wsFilter),
      (snap) => {
        const docsWithTime = snap.docs.map((d) => {
          const raw = d.data();
          const item: Pedido = {
            id: d.id,
            orden: String(raw.orden || ''),
            fecha: String(raw.fecha || ''),
            cliente_id: String(raw.cliente_id || ''),
            cliente_nombre: String(raw.cliente_nombre || ''),
            estado: raw.estado,
            observaciones: String(raw.observaciones || ''),
            items: Array.isArray(raw.items) ? raw.items : [],
            guia_despacho: raw.guia_despacho ?? undefined,
            transporte_despacho: raw.transporte_despacho ?? undefined,
            fecha_despacho: raw.fecha_despacho ?? undefined,
            orden_despacho: raw.orden_despacho ?? undefined,
          };
          return { item, ts: getMillis(raw.createdAt) };
        });

        docsWithTime.sort((a, b) => {
          if (b.ts !== a.ts) return b.ts - a.ts;
          return b.item.orden.localeCompare(a.item.orden);
        });

        state = { ...state, pedidos: docsWithTime.map((x) => x.item) };
        emit();
      },
      reportErr(OperationType.LIST, 'pedidos')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'ordenesInventario'), wsFilter),
      (snap) => {
        const docsWithTime = snap.docs.map((d) => {
          const raw = d.data();
          const item: OrdenInventario = {
            id: d.id,
            codigo: String(raw.codigo || ''),
            fecha: String(raw.fecha || ''),
            tipo: raw.tipo,
            nivel_filtro: raw.nivel_filtro || 'TODOS',
            criterios: Array.isArray(raw.criterios) ? raw.criterios : [],
            operario_id: String(raw.operario_id || ''),
            operario_nombre: String(raw.operario_nombre || ''),
            asignado_por: String(raw.asignado_por || ''),
            asignado_rol: raw.asignado_rol,
            estado: raw.estado,
            ajuste_aplicado: Boolean(raw.ajuste_aplicado),
            observaciones: String(raw.observaciones || ''),
            items: Array.isArray(raw.items) ? raw.items : [],
            fecha_completado: raw.fecha_completado ?? undefined,
          };
          return { item, ts: getMillis(raw.createdAt) };
        });

        docsWithTime.sort((a, b) => {
          if (b.ts !== a.ts) return b.ts - a.ts;
          return b.item.codigo.localeCompare(a.item.codigo);
        });

        state = { ...state, ordenesInventario: docsWithTime.map((x) => x.item) };
        emit();
      },
      reportErr(OperationType.LIST, 'ordenesInventario')
    )
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

// ============================================================================
// OPERACIONES TRANSACCIONALES DEL ALMACÉN
// ============================================================================
export async function registrarRecepcionFirestore(
  dbActual: WmsDatabase,
  payload: RecepcionPayload,
  uid: string
): Promise<string> {
  try {
    return await runTransaction(db, async (tx) => {
      const countersRef = doc(db, 'meta', 'counters');
      const countersSnap = await tx.get(countersRef);
      const corrActual = countersSnap.exists()
        ? Number(countersSnap.data().correlativoRecepcion) || 1
        : 1;
      const ordenStr = `REC-${String(corrActual).padStart(6, '0')}`;

      // Agrupar líneas que apunten a la misma clave de inventario dentro de la misma recepción
      interface InvTarget {
        docId: string;
        ubicacion_id: string;
        cliente_id: string;
        cliente_nombre: string;
        codigo: string;
        cod_adic: string;
        descripcion: string;
        um: string;
        almacen_estado: string;
        deltaCantidad: number;
        volumen_unitario: number;
      }

      const targets = new Map<string, InvTarget>();
      const ubiIncrements = new Map<string, number>();

      for (const item of payload.lineas) {
        const existingMatch = dbActual.inventario.find(
          (inv) =>
            inv.ubicacion_id === item.ubicacion_id &&
            inv.cliente_id === payload.clienteId &&
            inv.codigo === item.codigo &&
            inv.um === item.um &&
            inv.almacen_estado === payload.almacen
        );
        const docId =
          existingMatch?.id ??
          crearInventarioDocId(
            item.ubicacion_id,
            payload.clienteId,
            item.codigo,
            item.um,
            payload.almacen
          );

        const prev = targets.get(docId);
        if (prev) {
          prev.deltaCantidad = Number((prev.deltaCantidad + item.cantidad).toFixed(2));
        } else {
          targets.set(docId, {
            docId,
            ubicacion_id: sanitizarId(item.ubicacion_id, 'ubi'),
            cliente_id: sanitizarId(payload.clienteId, 'cli'),
            cliente_nombre: recortarTexto(payload.clienteNombre, 140),
            codigo: recortarTexto(item.codigo, 64),
            cod_adic: recortarTexto(item.cod_adic, 64),
            descripcion: recortarTexto(item.descripcion, 180),
            um: recortarTexto(item.um, 16),
            almacen_estado: recortarTexto(payload.almacen, 80),
            deltaCantidad: item.cantidad,
            volumen_unitario: Math.max(0, Number(item.volumen_unitario) || 0),
          });
        }

        ubiIncrements.set(item.ubicacion_id, (ubiIncrements.get(item.ubicacion_id) || 0) + 1);
      }

      // Leer todos los documentos de inventario involucrados ANTES de escribir
      const invSnaps = new Map<string, Awaited<ReturnType<typeof tx.get>>>();
      for (const [docId] of targets) {
        invSnaps.set(docId, await tx.get(doc(db, 'inventario', docId)));
      }

      // Escribir inventario
      for (const [docId, t] of targets) {
        const ref = doc(db, 'inventario', docId);
        const snap = invSnaps.get(docId);
        if (snap && snap.exists()) {
          const prevData = snap.data() as Partial<InventarioItem>;
          const cantPrev = Number(prevData.cantidad) || 0;
          const nuevaCant = Number((cantPrev + t.deltaCantidad).toFixed(2));
          tx.update(ref, {
            cod_adic: t.cod_adic,
            descripcion: t.descripcion,
            cantidad: nuevaCant,
            volumen_unitario: t.volumen_unitario,
            volumen_total: calcularVolumenTotal(t.volumen_unitario, nuevaCant),
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(ref, {
            id: docId,
            ubicacion_id: t.ubicacion_id,
            cliente_id: t.cliente_id,
            cliente_nombre: t.cliente_nombre,
            codigo: t.codigo,
            cod_adic: t.cod_adic,
            descripcion: t.descripcion,
            um: t.um,
            almacen_estado: t.almacen_estado,
            cantidad: t.deltaCantidad,
            volumen_unitario: t.volumen_unitario,
            volumen_total: calcularVolumenTotal(t.volumen_unitario, t.deltaCantidad),
            workspaceId: WORKSPACE_ID,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Escribir Kardex inmutable
      payload.lineas.forEach((item, i) => {
        const kId = crearIdUnico('krec', i);
        tx.set(doc(db, 'kardex', kId), {
          id: kId,
          fecha: recortarTexto(payload.fecha, 16),
          tipo_movimiento: 'INGRESO',
          orden: ordenStr,
          guia: recortarTexto(payload.guia, 64),
          cliente_id: recortarTexto(payload.clienteId, 128),
          cliente_nombre: recortarTexto(payload.clienteNombre, 140),
          transporte: recortarTexto(payload.transporte, 100),
          ubicacion_id: recortarTexto(item.ubicacion_id, 64),
          ubicacion_origen: null,
          codigo: recortarTexto(item.codigo, 64),
          cod_adic: recortarTexto(item.cod_adic, 64),
          descripcion: recortarTexto(item.descripcion, 180),
          um: recortarTexto(item.um, 16),
          almacen: recortarTexto(payload.almacen, 80),
          cantidad: Math.max(0, Number(item.cantidad) || 0),
          volumen_unitario: Math.max(0, Number(item.volumen_unitario) || 0),
          volumen_total: Math.max(0, Number(item.volumen_total) || 0),
          observaciones: recortarTexto(payload.observaciones, 300),
          workspaceId: WORKSPACE_ID,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      });

      // Actualizar contador de movimientos en ubicaciones
      for (const [ubiId, incVal] of ubiIncrements) {
        tx.update(doc(db, 'ubicaciones', sanitizarId(ubiId, 'ubi')), {
          movimientos: increment(incVal),
          updatedAt: serverTimestamp(),
        });
      }

      // Incrementar correlativo
      if (countersSnap.exists()) {
        tx.update(countersRef, {
          correlativoRecepcion: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(countersRef, {
          correlativoRecepcion: corrActual + 1,
          correlativoPedido: 1,
          correlativoDespacho: 1,
          correlativoTraslado: 1,
          correlativoInventario: 1,
          seeded: false,
          workspaceId: WORKSPACE_ID,
          updatedAt: serverTimestamp(),
        });
      }

      return ordenStr;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'kardex');
  }
}

export async function crearPedidoFirestore(
  payload: NuevoPedidoPayload,
  uid: string
): Promise<string> {
  try {
    return await runTransaction(db, async (tx) => {
      const countersRef = doc(db, 'meta', 'counters');
      const countersSnap = await tx.get(countersRef);
      const corrActual = countersSnap.exists()
        ? Number(countersSnap.data().correlativoPedido) || 1
        : 1;
      const ordenStr = `PED-${String(corrActual).padStart(6, '0')}`;
      const pedidoId = crearIdUnico('ped');

      tx.set(doc(db, 'pedidos', pedidoId), {
        id: pedidoId,
        orden: ordenStr,
        fecha: recortarTexto(payload.fecha, 16),
        cliente_id: sanitizarId(payload.clienteId, 'cli'),
        cliente_nombre: recortarTexto(payload.clienteNombre, 140),
        estado: 'PENDIENTE',
        observaciones: recortarTexto(payload.observaciones, 300),
        items: payload.items,
        workspaceId: WORKSPACE_ID,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (countersSnap.exists()) {
        tx.update(countersRef, {
          correlativoPedido: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(countersRef, {
          correlativoRecepcion: 1,
          correlativoPedido: corrActual + 1,
          correlativoDespacho: 1,
          correlativoTraslado: 1,
          correlativoInventario: 1,
          seeded: false,
          workspaceId: WORKSPACE_ID,
          updatedAt: serverTimestamp(),
        });
      }

      return ordenStr;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'pedidos');
  }
}

export async function anularPedidoFirestore(pedidoId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'pedidos', pedidoId), {
      estado: 'ANULADO',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pedidos/${pedidoId}`);
  }
}

export async function confirmarDespachoMasivoFirestore(
  dbActual: WmsDatabase,
  payloads: DespachoPayload[],
  uid: string
): Promise<{ despachosOk: number; ultimaOrden: string; errores: string[] }> {
  let despachosOk = 0;
  let ultimaOrden = '';
  const errores: string[] = [];

  for (let pIdx = 0; pIdx < payloads.length; pIdx++) {
    const payload = payloads[pIdx];
    try {
      const ordenDespacho = await runTransaction(db, async (tx) => {
        const pedidoRef = doc(db, 'pedidos', payload.pedidoId);
        const countersRef = doc(db, 'meta', 'counters');
        const [pedidoSnap, countersSnap] = await Promise.all([
          tx.get(pedidoRef),
          tx.get(countersRef),
        ]);

        if (!pedidoSnap.exists()) {
          throw new Error('Pedido no encontrado.');
        }
        const pedido = pedidoSnap.data() as Pedido;
        if (pedido.estado !== 'PENDIENTE') {
          throw new Error(`El pedido ${pedido.orden} ya fue procesado (${pedido.estado}).`);
        }

        // Resolver y leer todos los saldos de inventario involucrados
        const invDeltas = new Map<string, { cantidadADescontar: number; lineaRef: Pedido['items'][number] }>();
        const ubiIncs = new Map<string, number>();

        for (const linea of pedido.items) {
          const match = dbActual.inventario.find(
            (inv) =>
              inv.ubicacion_id === linea.ubicacion_id &&
              inv.cliente_id === pedido.cliente_id &&
              inv.codigo === linea.codigo &&
              inv.um === linea.um &&
              inv.almacen_estado === linea.almacen_estado
          );
          const docId =
            match?.id ??
            crearInventarioDocId(
              linea.ubicacion_id,
              pedido.cliente_id,
              linea.codigo,
              linea.um,
              linea.almacen_estado
            );
          const prev = invDeltas.get(docId);
          invDeltas.set(docId, {
            cantidadADescontar: Number(((prev?.cantidadADescontar || 0) + linea.cantidad).toFixed(2)),
            lineaRef: linea,
          });
          ubiIncs.set(linea.ubicacion_id, (ubiIncs.get(linea.ubicacion_id) || 0) + 1);
        }

        const invSnaps = new Map<string, Awaited<ReturnType<typeof tx.get>>>();
        for (const [docId] of invDeltas) {
          invSnaps.set(docId, await tx.get(doc(db, 'inventario', docId)));
        }

        // Validar stock disponible en vivo
        for (const [docId, { cantidadADescontar, lineaRef }] of invDeltas) {
          const snap = invSnaps.get(docId);
          const snapData = snap && snap.exists() ? (snap.data() as Partial<InventarioItem>) : null;
          const disponible = snapData ? Number(snapData.cantidad) || 0 : 0;
          if (disponible < cantidadADescontar) {
            throw new Error(
              `Stock insuficiente en ${lineaRef.ubicacion_id} para ${lineaRef.codigo} (${pedido.orden}).`
            );
          }
        }

        const corrActual = countersSnap.exists()
          ? Number(countersSnap.data().correlativoDespacho) || 1
          : 1;
        const ordenDesp = `DES-${String(corrActual).padStart(6, '0')}`;

        // Actualizar/eliminar saldos de inventario
        for (const [docId, { cantidadADescontar }] of invDeltas) {
          const ref = doc(db, 'inventario', docId);
          const snap = invSnaps.get(docId)!;
          const prevData = snap.data() as InventarioItem;
          const nuevaCant = Number((prevData.cantidad - cantidadADescontar).toFixed(2));
          if (nuevaCant <= 0) {
            tx.delete(ref);
          } else {
            tx.update(ref, {
              cantidad: nuevaCant,
              volumen_total: calcularVolumenTotal(prevData.volumen_unitario, nuevaCant),
              updatedBy: uid,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Marcar pedido como DESPACHADO
        tx.update(pedidoRef, {
          estado: 'DESPACHADO',
          guia_despacho: recortarTexto(payload.guiaDespacho, 64),
          transporte_despacho: recortarTexto(payload.transporte, 100),
          fecha_despacho: recortarTexto(payload.fechaDespacho, 16),
          orden_despacho: ordenDesp,
          updatedAt: serverTimestamp(),
        });

        // Registrar Kardex de SALIDA
        pedido.items.forEach((linea, idx) => {
          const kId = crearIdUnico('ksal', pIdx * 100 + idx);
          tx.set(doc(db, 'kardex', kId), {
            id: kId,
            fecha: recortarTexto(payload.fechaDespacho, 16),
            tipo_movimiento: 'SALIDA',
            orden: ordenDesp,
            guia: recortarTexto(payload.guiaDespacho, 64),
            cliente_id: recortarTexto(pedido.cliente_id, 128),
            cliente_nombre: recortarTexto(pedido.cliente_nombre, 140),
            transporte: recortarTexto(payload.transporte, 100),
            ubicacion_id: recortarTexto(linea.ubicacion_id, 64),
            ubicacion_origen: null,
            codigo: recortarTexto(linea.codigo, 64),
            cod_adic: recortarTexto(linea.cod_adic, 64),
            descripcion: recortarTexto(linea.descripcion, 180),
            um: recortarTexto(linea.um, 16),
            almacen: recortarTexto(linea.almacen_estado, 80),
            cantidad: Math.max(0, Number(linea.cantidad) || 0),
            volumen_unitario: Math.max(0, Number(linea.volumen_unitario) || 0),
            volumen_total: Math.max(0, Number(linea.volumen_total) || 0),
            observaciones: recortarTexto(
              payload.observaciones || `Salida pedido ${pedido.orden}`,
              300
            ),
            workspaceId: WORKSPACE_ID,
            createdBy: uid,
            createdAt: serverTimestamp(),
          });
        });

        // Incrementar movimientos de ubicaciones
        for (const [ubiId, incVal] of ubiIncs) {
          tx.update(doc(db, 'ubicaciones', sanitizarId(ubiId, 'ubi')), {
            movimientos: increment(incVal),
            updatedAt: serverTimestamp(),
          });
        }

        if (countersSnap.exists()) {
          tx.update(countersRef, {
            correlativoDespacho: increment(1),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(countersRef, {
            correlativoRecepcion: 1,
            correlativoPedido: 1,
            correlativoDespacho: corrActual + 1,
            correlativoTraslado: 1,
            correlativoInventario: 1,
            seeded: false,
            workspaceId: WORKSPACE_ID,
            updatedAt: serverTimestamp(),
          });
        }

        return ordenDesp;
      });

      despachosOk++;
      ultimaOrden = ordenDespacho;
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('Stock insuficiente') || error.message.includes('ya fue procesado'))
      ) {
        errores.push(error.message);
      } else {
        handleFirestoreError(error, OperationType.WRITE, `pedidos/${payload.pedidoId}`);
      }
    }
  }

  return { despachosOk, ultimaOrden, errores };
}

export async function confirmarTrasladoFirestore(
  dbActual: WmsDatabase,
  payload: TrasladoPayload,
  uid: string
): Promise<string> {
  try {
    return await runTransaction(db, async (tx) => {
      const countersRef = doc(db, 'meta', 'counters');
      const countersSnap = await tx.get(countersRef);
      const corrActual = countersSnap.exists()
        ? Number(countersSnap.data().correlativoTraslado) || 1
        : 1;
      const ordenTraslado = `TRA-${String(corrActual).padStart(6, '0')}`;

      // Mapear todos los documentos de origen y destino
      const allInvIds = new Set<string>();
      const destIdPorLinea: string[] = [];

      payload.lineas.forEach((linea) => {
        allInvIds.add(linea.inventarioId);
        const origenLocal = dbActual.inventario.find((i) => i.id === linea.inventarioId);
        const destMatch = origenLocal
          ? dbActual.inventario.find(
              (inv) =>
                inv.ubicacion_id === linea.ubicacionDestino &&
                inv.cliente_id === origenLocal.cliente_id &&
                inv.codigo === origenLocal.codigo &&
                inv.um === origenLocal.um &&
                inv.almacen_estado === origenLocal.almacen_estado
            )
          : undefined;
        const destId =
          destMatch?.id ??
          crearInventarioDocId(
            linea.ubicacionDestino,
            origenLocal?.cliente_id || linea.clienteId,
            linea.codigo,
            linea.um,
            linea.almacenEstado
          );
        destIdPorLinea.push(destId);
        allInvIds.add(destId);
      });

      // Leer TODOS los docs de inventario antes de escribir
      const liveState = new Map<string, { exists: boolean; data: InventarioItem | null }>();
      for (const invId of allInvIds) {
        const snap = await tx.get(doc(db, 'inventario', invId));
        liveState.set(invId, {
          exists: snap.exists(),
          data: snap.exists() ? (snap.data() as InventarioItem) : null,
        });
      }

      const ubiIncs = new Map<string, number>();

      // Simular mutaciones sobre liveState para soportar múltiples líneas en el mismo origen/destino
      const kardexRows: Array<{
        id: string;
        ubicacion_origen: string;
        ubicacion_id: string;
        cliente_id: string;
        cliente_nombre: string;
        codigo: string;
        cod_adic: string;
        descripcion: string;
        um: string;
        almacen: string;
        cantidad: number;
        volumen_unitario: number;
        volumen_total: number;
      }> = [];

      for (let i = 0; i < payload.lineas.length; i++) {
        const linea = payload.lineas[i];
        const origenEntry = liveState.get(linea.inventarioId);
        if (!origenEntry?.data || origenEntry.data.cantidad < linea.cantidad) {
          throw new Error(
            `Stock insuficiente en ${linea.ubicacionOrigen} para ${linea.codigo}. Verifica las cantidades.`
          );
        }

        const origen = origenEntry.data;
        const nuevaCantOrigen = Number((origen.cantidad - linea.cantidad).toFixed(2));
        origenEntry.data = {
          ...origen,
          cantidad: nuevaCantOrigen,
          volumen_unitario: linea.volumenUnitario,
          volumen_total: calcularVolumenTotal(linea.volumenUnitario, nuevaCantOrigen),
        };

        const destId = destIdPorLinea[i];
        const destEntry = liveState.get(destId)!;
        if (destEntry.data) {
          const nuevaCantDest = Number((destEntry.data.cantidad + linea.cantidad).toFixed(2));
          destEntry.data = {
            ...destEntry.data,
            cantidad: nuevaCantDest,
            volumen_unitario: linea.volumenUnitario,
            volumen_total: calcularVolumenTotal(linea.volumenUnitario, nuevaCantDest),
          };
        } else {
          destEntry.data = {
            id: destId,
            ubicacion_id: sanitizarId(linea.ubicacionDestino, 'ubi'),
            cliente_id: sanitizarId(origen.cliente_id, 'cli'),
            cliente_nombre: recortarTexto(origen.cliente_nombre, 140),
            codigo: recortarTexto(origen.codigo, 64),
            cod_adic: recortarTexto(origen.cod_adic, 64),
            descripcion: recortarTexto(origen.descripcion, 180),
            um: recortarTexto(origen.um, 16),
            almacen_estado: recortarTexto(origen.almacen_estado, 80),
            cantidad: linea.cantidad,
            volumen_unitario: linea.volumenUnitario,
            volumen_total: linea.volumenTotal,
          };
        }

        ubiIncs.set(linea.ubicacionOrigen, (ubiIncs.get(linea.ubicacionOrigen) || 0) + 1);
        ubiIncs.set(linea.ubicacionDestino, (ubiIncs.get(linea.ubicacionDestino) || 0) + 1);

        kardexRows.push({
          id: crearIdUnico('ktra', i),
          ubicacion_origen: recortarTexto(linea.ubicacionOrigen, 64),
          ubicacion_id: recortarTexto(linea.ubicacionDestino, 64),
          cliente_id: recortarTexto(origen.cliente_id, 128),
          cliente_nombre: recortarTexto(origen.cliente_nombre, 140),
          codigo: recortarTexto(origen.codigo, 64),
          cod_adic: recortarTexto(origen.cod_adic, 64),
          descripcion: recortarTexto(origen.descripcion, 180),
          um: recortarTexto(origen.um, 16),
          almacen: recortarTexto(origen.almacen_estado, 80),
          cantidad: linea.cantidad,
          volumen_unitario: linea.volumenUnitario,
          volumen_total: linea.volumenTotal,
        });
      }

      // Aplicar cambios finales de inventario en Firestore
      for (const [invId, entry] of liveState) {
        const ref = doc(db, 'inventario', invId);
        if (!entry.data || entry.data.cantidad <= 0) {
          if (entry.exists) {
            tx.delete(ref);
          }
        } else if (entry.exists) {
          tx.update(ref, {
            cantidad: entry.data.cantidad,
            volumen_unitario: entry.data.volumen_unitario,
            volumen_total: entry.data.volumen_total,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(ref, {
            ...entry.data,
            workspaceId: WORKSPACE_ID,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Escribir Kardex de TRASLADO
      kardexRows.forEach((kr) => {
        tx.set(doc(db, 'kardex', kr.id), {
          id: kr.id,
          fecha: recortarTexto(payload.fecha, 16),
          tipo_movimiento: 'TRASLADO',
          orden: ordenTraslado,
          guia: 'TRASLADO INTERNO',
          cliente_id: kr.cliente_id,
          cliente_nombre: kr.cliente_nombre,
          transporte: 'Movimiento Interno',
          ubicacion_id: kr.ubicacion_id,
          ubicacion_origen: kr.ubicacion_origen,
          codigo: kr.codigo,
          cod_adic: kr.cod_adic,
          descripcion: kr.descripcion,
          um: kr.um,
          almacen: kr.almacen,
          cantidad: kr.cantidad,
          volumen_unitario: kr.volumen_unitario,
          volumen_total: kr.volumen_total,
          observaciones: recortarTexto(
            payload.observaciones || `Traslado ${kr.ubicacion_origen} -> ${kr.ubicacion_id}`,
            300
          ),
          workspaceId: WORKSPACE_ID,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      });

      for (const [ubiId, incVal] of ubiIncs) {
        tx.update(doc(db, 'ubicaciones', sanitizarId(ubiId, 'ubi')), {
          movimientos: increment(incVal),
          updatedAt: serverTimestamp(),
        });
      }

      if (countersSnap.exists()) {
        tx.update(countersRef, {
          correlativoTraslado: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(countersRef, {
          correlativoRecepcion: 1,
          correlativoPedido: 1,
          correlativoDespacho: 1,
          correlativoTraslado: corrActual + 1,
          correlativoInventario: 1,
          seeded: false,
          workspaceId: WORKSPACE_ID,
          updatedAt: serverTimestamp(),
        });
      }

      return ordenTraslado;
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Stock insuficiente')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'inventario');
  }
}

// ============================================================================
// INVENTARIOS Y CONTEOS CÍCLICOS
// ============================================================================
export async function crearOrdenInventarioFirestore(
  payload: NuevaOrdenInventarioPayload,
  sesion: SesionUsuario
): Promise<string> {
  try {
    return await runTransaction(db, async (tx) => {
      const countersRef = doc(db, 'meta', 'counters');
      const countersSnap = await tx.get(countersRef);
      const corrActual = countersSnap.exists()
        ? Number(countersSnap.data().correlativoInventario) || 1
        : 1;
      const codigo = `INV-${String(corrActual).padStart(6, '0')}`;
      const ordenId = crearIdUnico('oinv');

      tx.set(doc(db, 'ordenesInventario', ordenId), {
        id: ordenId,
        codigo,
        fecha: recortarTexto(payload.fecha, 16),
        tipo: payload.tipo,
        nivel_filtro: payload.nivelFiltro,
        criterios: payload.criterios.slice(0, 200),
        operario_id: sanitizarId(payload.operarioId, 'usr'),
        operario_nombre: recortarTexto(payload.operarioNombre, 120),
        asignado_por: recortarTexto(sesion.nombre, 120),
        asignado_rol: sesion.rol,
        estado: 'ASIGNADO',
        ajuste_aplicado: false,
        observaciones: recortarTexto(payload.observaciones, 300),
        items: payload.items.slice(0, 200),
        fecha_completado: null,
        workspaceId: WORKSPACE_ID,
        createdBy: sesion.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (countersSnap.exists()) {
        tx.update(countersRef, {
          correlativoInventario: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(countersRef, {
          correlativoRecepcion: 1,
          correlativoPedido: 1,
          correlativoDespacho: 1,
          correlativoTraslado: 1,
          correlativoInventario: corrActual + 1,
          seeded: false,
          workspaceId: WORKSPACE_ID,
          updatedAt: serverTimestamp(),
        });
      }

      return codigo;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'ordenesInventario');
  }
}

export async function actualizarConteoInventarioFirestore(
  ordenId: string,
  items: TareaInventarioLinea[],
  finalizar: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'ordenesInventario', ordenId), {
      estado: finalizar ? 'COMPLETADO' : 'EN_PROCESO',
      items,
      fecha_completado: finalizar ? obtenerFechaHoy() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ordenesInventario/${ordenId}`);
  }
}

export async function anularOrdenInventarioFirestore(ordenId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'ordenesInventario', ordenId), {
      estado: 'ANULADO',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ordenesInventario/${ordenId}`);
  }
}

export async function aplicarAjusteInventarioFirestore(
  dbActual: WmsDatabase,
  orden: OrdenInventario,
  uid: string
): Promise<void> {
  try {
    const hoy = obtenerFechaHoy();
    const batch = writeBatch(db);

    batch.update(doc(db, 'ordenesInventario', orden.id), {
      ajuste_aplicado: true,
      updatedAt: serverTimestamp(),
    });

    orden.items.forEach((it, idx) => {
      if (
        it.codigo === 'VACIA' ||
        it.stock_contado === null ||
        it.diferencia === null ||
        it.diferencia === 0
      ) {
        return;
      }

      const match = dbActual.inventario.find(
        (inv) =>
          inv.ubicacion_id === it.ubicacion_id &&
          inv.cliente_id === it.cliente_id &&
          inv.codigo === it.codigo &&
          inv.um === it.um &&
          inv.almacen_estado === it.almacen_estado
      );

      if (match) {
        const invRef = doc(db, 'inventario', match.id);
        if (it.stock_contado <= 0) {
          batch.delete(invRef);
        } else {
          batch.update(invRef, {
            cantidad: it.stock_contado,
            volumen_unitario: it.volumen_unitario,
            volumen_total: calcularVolumenTotal(it.volumen_unitario, it.stock_contado),
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const absDif = Math.abs(it.diferencia);
      const kId = crearIdUnico('kaj', idx);
      batch.set(doc(db, 'kardex', kId), {
        id: kId,
        fecha: hoy,
        tipo_movimiento: it.diferencia > 0 ? 'INGRESO' : 'SALIDA',
        orden: recortarTexto(orden.codigo, 40),
        guia: 'AJUSTE INVENTARIO',
        cliente_id: recortarTexto(it.cliente_id, 128),
        cliente_nombre: recortarTexto(it.cliente_nombre, 140),
        transporte: recortarTexto(`Conteo ${orden.operario_nombre}`, 100),
        ubicacion_id: recortarTexto(it.ubicacion_id, 64),
        ubicacion_origen: null,
        codigo: recortarTexto(it.codigo, 64),
        cod_adic: recortarTexto(it.cod_adic, 64),
        descripcion: recortarTexto(it.descripcion, 180),
        um: recortarTexto(it.um, 16),
        almacen: recortarTexto(it.almacen_estado, 80),
        cantidad: absDif,
        volumen_unitario: Math.max(0, Number(it.volumen_unitario) || 0),
        volumen_total: calcularVolumenTotal(it.volumen_unitario, absDif),
        observaciones: recortarTexto(
          it.observacion ||
            `Ajuste por inventario ${orden.codigo} (${it.diferencia > 0 ? 'sobrante' : 'faltante'})`,
          300
        ),
        workspaceId: WORKSPACE_ID,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ordenesInventario/${orden.id}`);
  }
}

// ============================================================================
// MAESTROS (PRODUCTOS, BODEGAS, UBICACIONES, ESTADOS, CLIENTES, TRANSPORTES)
// ============================================================================
export async function guardarProductoFirestore(
  dbActual: WmsDatabase,
  prod: Producto,
  uid: string
): Promise<boolean> {
  const codigo = sanitizarId(prod.codigo.toUpperCase(), 'SKU');
  const existe = dbActual.productos.some((p) => p.codigo === codigo);
  const prodRef = doc(db, 'productos', codigo);

  try {
    const batch = writeBatch(db);
    const huellaUnidad = {
      alto: Math.max(0, Number(prod.huella_unidad.alto) || 0),
      ancho: Math.max(0, Number(prod.huella_unidad.ancho) || 0),
      largo: Math.max(0, Number(prod.huella_unidad.largo) || 0),
      peso: Math.max(0, Number(prod.huella_unidad.peso) || 0),
      m3: Math.max(0, Number(prod.huella_unidad.m3) || 0),
    };
    const huellaCaja = {
      alto: Math.max(0, Number(prod.huella_caja.alto) || 0),
      ancho: Math.max(0, Number(prod.huella_caja.ancho) || 0),
      largo: Math.max(0, Number(prod.huella_caja.largo) || 0),
      peso: Math.max(0, Number(prod.huella_caja.peso) || 0),
      m3: Math.max(0, Number(prod.huella_caja.m3) || 0),
      und: Math.max(1, Math.round(Number(prod.huella_caja.und) || 1)),
    };

    if (existe) {
      batch.update(prodRef, {
        cod_adic: recortarTexto(prod.cod_adic, 64),
        descripcion: recortarTexto(prod.descripcion, 180),
        um: prod.um,
        barra: recortarTexto(prod.barra, 64),
        familia: recortarTexto(prod.familia, 80),
        huella_unidad: huellaUnidad,
        huella_caja: huellaCaja,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(prodRef, {
        id: codigo,
        codigo,
        cod_adic: recortarTexto(prod.cod_adic, 64),
        descripcion: recortarTexto(prod.descripcion, 180),
        um: prod.um,
        barra: recortarTexto(prod.barra, 64),
        familia: recortarTexto(prod.familia, 80),
        huella_unidad: huellaUnidad,
        huella_caja: huellaCaja,
        workspaceId: WORKSPACE_ID,
        updatedAt: serverTimestamp(),
      });
    }

    // Sincronizar inventario activo del mismo SKU
    const prodNormalizado: Producto = {
      ...prod,
      id: codigo,
      codigo,
      huella_unidad: huellaUnidad,
      huella_caja: huellaCaja,
    };
    dbActual.inventario
      .filter((inv) => inv.codigo === codigo)
      .forEach((inv) => {
        const nuevoVu = obtenerVolumenUnitario(prodNormalizado, inv.um);
        batch.update(doc(db, 'inventario', inv.id), {
          cod_adic: recortarTexto(prod.cod_adic, 64),
          descripcion: recortarTexto(prod.descripcion, 180),
          volumen_unitario: nuevoVu,
          volumen_total: calcularVolumenTotal(nuevoVu, inv.cantidad),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      });

    await batch.commit();
    return existe;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `productos/${codigo}`);
  }
}

export async function importarProductosFirestore(
  dbActual: WmsDatabase,
  productosNuevos: Producto[],
  uid: string
): Promise<void> {
  const existentes = new Set(dbActual.productos.map((p) => p.codigo));
  const CHUNK = 350;

  try {
    for (let start = 0; start < productosNuevos.length; start += CHUNK) {
      const slice = productosNuevos.slice(start, start + CHUNK);
      const batch = writeBatch(db);

      slice.forEach((prod) => {
        const codigo = sanitizarId(prod.codigo.toUpperCase(), 'SKU');
        const ref = doc(db, 'productos', codigo);
        const huellaUnidad = {
          alto: Math.max(0, Number(prod.huella_unidad.alto) || 0),
          ancho: Math.max(0, Number(prod.huella_unidad.ancho) || 0),
          largo: Math.max(0, Number(prod.huella_unidad.largo) || 0),
          peso: Math.max(0, Number(prod.huella_unidad.peso) || 0),
          m3: Math.max(0, Number(prod.huella_unidad.m3) || 0),
        };
        const huellaCaja = {
          alto: Math.max(0, Number(prod.huella_caja.alto) || 0),
          ancho: Math.max(0, Number(prod.huella_caja.ancho) || 0),
          largo: Math.max(0, Number(prod.huella_caja.largo) || 0),
          peso: Math.max(0, Number(prod.huella_caja.peso) || 0),
          m3: Math.max(0, Number(prod.huella_caja.m3) || 0),
          und: Math.max(1, Math.round(Number(prod.huella_caja.und) || 1)),
        };

        if (existentes.has(codigo)) {
          batch.update(ref, {
            cod_adic: recortarTexto(prod.cod_adic, 64),
            descripcion: recortarTexto(prod.descripcion, 180),
            um: prod.um,
            barra: recortarTexto(prod.barra, 64),
            familia: recortarTexto(prod.familia, 80),
            huella_unidad: huellaUnidad,
            huella_caja: huellaCaja,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: codigo,
            codigo,
            cod_adic: recortarTexto(prod.cod_adic, 64),
            descripcion: recortarTexto(prod.descripcion, 180),
            um: prod.um,
            barra: recortarTexto(prod.barra, 64),
            familia: recortarTexto(prod.familia, 80),
            huella_unidad: huellaUnidad,
            huella_caja: huellaCaja,
            workspaceId: WORKSPACE_ID,
            updatedAt: serverTimestamp(),
          });
          existentes.add(codigo);
        }
      });

      await batch.commit();
    }

    // Sincronizar inventario afectado si corresponde
    const mapaNuevos = new Map<string, Producto>();
    productosNuevos.forEach((p) => {
      const codigo = sanitizarId(p.codigo.toUpperCase(), 'SKU');
      mapaNuevos.set(codigo, { ...p, id: codigo, codigo });
    });

    const invAfectados = dbActual.inventario.filter((inv) => mapaNuevos.has(inv.codigo));
    for (let start = 0; start < invAfectados.length; start += CHUNK) {
      const slice = invAfectados.slice(start, start + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((inv) => {
        const prod = mapaNuevos.get(inv.codigo)!;
        const nuevoVu = obtenerVolumenUnitario(prod, inv.um);
        batch.update(doc(db, 'inventario', inv.id), {
          cod_adic: recortarTexto(prod.cod_adic, 64),
          descripcion: recortarTexto(prod.descripcion, 180),
          volumen_unitario: nuevoVu,
          volumen_total: calcularVolumenTotal(nuevoVu, inv.cantidad),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'productos');
  }
}

export async function eliminarProductoFirestore(codigo: string): Promise<void> {
  const id = sanitizarId(codigo, 'SKU');
  try {
    await deleteDoc(doc(db, 'productos', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `productos/${id}`);
  }
}

export async function crearBodegaFirestore(
  bodega: Bodega,
  ubicacionesNuevas: Ubicacion[],
  uid: string
): Promise<void> {
  const bodCod = sanitizarId(bodega.codigo.toUpperCase(), 'BOD');
  try {
    // Primero creamos la bodega para garantizar existsAfter incluso con > 400 ubicaciones
    await setDoc(doc(db, 'bodegas', bodCod), {
      codigo: bodCod,
      nombre: recortarTexto(bodega.nombre, 120),
      tipo: bodega.tipo,
      eje1: Math.max(1, Math.min(100, Math.round(bodega.eje1))),
      eje2: Math.max(1, Math.min(100, Math.round(bodega.eje2))),
      altura: Math.max(0, Math.min(30, Math.round(bodega.altura))),
      workspaceId: WORKSPACE_ID,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });

    const CHUNK = 350;
    for (let start = 0; start < ubicacionesNuevas.length; start += CHUNK) {
      const slice = ubicacionesNuevas.slice(start, start + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((u) => {
        const uId = sanitizarId(u.id, 'ubi');
        batch.set(doc(db, 'ubicaciones', uId), {
          id: uId,
          bodega: bodCod,
          tipo: u.tipo,
          eje1: recortarTexto(u.eje1, 16),
          eje2: recortarTexto(u.eje2, 16),
          altura: u.altura ? recortarTexto(u.altura, 16) : null,
          nivel: inferirNivelUbicacion(u),
          bloqueada: Boolean(u.bloqueada),
          movimientos: Math.max(0, Math.round(u.movimientos || 0)),
          workspaceId: WORKSPACE_ID,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bodegas/${bodCod}`);
  }
}

export async function eliminarBodegaFirestore(
  dbActual: WmsDatabase,
  codigo: string
): Promise<void> {
  const bodCod = sanitizarId(codigo, 'BOD');
  try {
    const ubisBod = dbActual.ubicaciones.filter((u) => u.bodega === bodCod);
    const CHUNK = 350;
    for (let start = 0; start < ubisBod.length; start += CHUNK) {
      const batch = writeBatch(db);
      ubisBod.slice(start, start + CHUNK).forEach((u) => {
        batch.delete(doc(db, 'ubicaciones', u.id));
      });
      await batch.commit();
    }
    await deleteDoc(doc(db, 'bodegas', bodCod));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bodegas/${bodCod}`);
  }
}

export async function agregarUbicacionFirestore(ubicacion: Ubicacion): Promise<void> {
  const uId = sanitizarId(ubicacion.id, 'ubi');
  try {
    await setDoc(doc(db, 'ubicaciones', uId), {
      id: uId,
      bodega: sanitizarId(ubicacion.bodega, 'BOD'),
      tipo: ubicacion.tipo,
      eje1: recortarTexto(ubicacion.eje1, 16),
      eje2: recortarTexto(ubicacion.eje2, 16),
      altura: ubicacion.altura ? recortarTexto(ubicacion.altura, 16) : null,
      nivel: inferirNivelUbicacion(ubicacion),
      bloqueada: Boolean(ubicacion.bloqueada),
      movimientos: Math.max(0, Math.round(ubicacion.movimientos || 0)),
      workspaceId: WORKSPACE_ID,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ubicaciones/${uId}`);
  }
}

export async function actualizarUbicacionFirestore(
  ubiId: string,
  patch: { nivel?: NivelUbicacion; bloqueada?: boolean }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'ubicaciones', ubiId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ubicaciones/${ubiId}`);
  }
}

export async function importarUbicacionesFirestore(
  dbActual: WmsDatabase,
  bodegasNuevas: Bodega[],
  ubicacionesNuevas: Ubicacion[],
  uid: string
): Promise<void> {
  const CHUNK = 350;
  try {
    // 1. Crear bodegas nuevas primero para satisfacer existsAfter
    const bodExistentes = new Set(dbActual.bodegas.map((b) => b.codigo));
    const bodCrear = bodegasNuevas.filter((b) => !bodExistentes.has(sanitizarId(b.codigo, 'BOD')));

    for (let start = 0; start < bodCrear.length; start += CHUNK) {
      const batch = writeBatch(db);
      bodCrear.slice(start, start + CHUNK).forEach((b) => {
        const bodCod = sanitizarId(b.codigo.toUpperCase(), 'BOD');
        batch.set(doc(db, 'bodegas', bodCod), {
          codigo: bodCod,
          nombre: recortarTexto(b.nombre, 120),
          tipo: b.tipo,
          eje1: Math.max(1, Math.min(100, Math.round(b.eje1))),
          eje2: Math.max(1, Math.min(100, Math.round(b.eje2))),
          altura: Math.max(0, Math.min(30, Math.round(b.altura))),
          workspaceId: WORKSPACE_ID,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    // 2. Crear o actualizar ubicaciones
    const ubiExistentes = new Set(dbActual.ubicaciones.map((u) => u.id));
    for (let start = 0; start < ubicacionesNuevas.length; start += CHUNK) {
      const batch = writeBatch(db);
      ubicacionesNuevas.slice(start, start + CHUNK).forEach((u) => {
        const uId = sanitizarId(u.id, 'ubi');
        const ref = doc(db, 'ubicaciones', uId);
        if (ubiExistentes.has(uId)) {
          batch.update(ref, {
            nivel: inferirNivelUbicacion(u),
            bloqueada: Boolean(u.bloqueada),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: uId,
            bodega: sanitizarId(u.bodega.toUpperCase(), 'BOD'),
            tipo: u.tipo,
            eje1: recortarTexto(u.eje1, 16),
            eje2: recortarTexto(u.eje2, 16),
            altura: u.altura ? recortarTexto(u.altura, 16) : null,
            nivel: inferirNivelUbicacion(u),
            bloqueada: Boolean(u.bloqueada),
            movimientos: Math.max(0, Math.round(u.movimientos || 0)),
            workspaceId: WORKSPACE_ID,
            updatedAt: serverTimestamp(),
          });
          ubiExistentes.add(uId);
        }
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'ubicaciones');
  }
}

export async function eliminarUbicacionFirestore(ubiId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'ubicaciones', ubiId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ubicaciones/${ubiId}`);
  }
}

export async function agregarAlmacenEstadoFirestore(
  estado: AlmacenEstado,
  uid: string
): Promise<void> {
  const id = sanitizarId(estado.id, 'est');
  try {
    await setDoc(doc(db, 'almacenes', id), {
      id,
      codigo: recortarTexto(estado.codigo, 32),
      nombre: recortarTexto(estado.nombre, 100),
      permite_despacho: Boolean(estado.permite_despacho),
      workspaceId: WORKSPACE_ID,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `almacenes/${id}`);
  }
}

export async function agregarClienteFirestore(cliente: Cliente, uid: string): Promise<void> {
  const id = sanitizarId(cliente.id, 'cli');
  try {
    await setDoc(doc(db, 'clientes', id), {
      id,
      ruc: recortarTexto(cliente.ruc, 32),
      nombre: recortarTexto(cliente.nombre, 140),
      workspaceId: WORKSPACE_ID,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `clientes/${id}`);
  }
}

export async function eliminarClienteFirestore(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'clientes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `clientes/${id}`);
  }
}

export async function agregarTransporteFirestore(
  transporte: Transporte,
  uid: string
): Promise<void> {
  const id = sanitizarId(transporte.id, 'tra');
  try {
    await setDoc(doc(db, 'transportes', id), {
      id,
      placa: recortarTexto(transporte.placa, 24),
      tipo: recortarTexto(transporte.tipo, 80),
      workspaceId: WORKSPACE_ID,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `transportes/${id}`);
  }
}

export async function eliminarTransporteFirestore(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'transportes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `transportes/${id}`);
  }
}

// ============================================================================
// ADMINISTRACIÓN DE USUARIOS Y ROLES RBAC EN FIRESTORE
// ============================================================================
export interface NuevoUsuarioPayload {
  nombre: string;
  usuario: string;
  password: string;
  rol: RolUsuario;
}

export async function crearUsuarioConAccesoFirestore(
  payload: NuevoUsuarioPayload,
  currentAdminUid: string
): Promise<UsuarioWMS> {
  const nombre = recortarTexto(payload.nombre, 120);
  const usuario = normalizarUsuarioLogin(payload.usuario);
  const password = payload.password;

  if (!nombre) {
    throw new Error('Ingresa el nombre completo del usuario.');
  }
  if (!usuario || usuario.length < 3) {
    throw new Error('El nombre de usuario debe tener al menos 3 caracteres (letras, números, punto o guion).');
  }
  if (!password || password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }

  const emailInterno = resolverEmailAuth(usuario);
  let newUid: string;

  try {
    newUid = await crearCuentaAuthSecundaria(emailInterno, password);
  } catch (error: unknown) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'auth/email-already-in-use') {
      throw new Error(`El usuario "${usuario}" ya existe en Firebase Auth. Elige otro nombre de usuario.`);
    }
    if (code === 'auth/weak-password') {
      throw new Error('La contraseña es muy débil. Usa al menos 6 caracteres.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Habilita el método "Correo electrónico/Contraseña" en Firebase Console → Authentication → Sign-in method.'
      );
    }
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo crear la cuenta en Firebase Auth.'
    );
  }

  const uidSanitizado = sanitizarId(newUid, 'usr');
  const userRef = doc(db, 'users', uidSanitizado);
  const privRef = doc(db, 'users', uidSanitizado, 'private', 'info');
  const adminRef = doc(db, 'admins', uidSanitizado);

  try {
    const batch = writeBatch(db);
    batch.set(userRef, {
      id: uidSanitizado,
      nombre,
      usuario,
      rol: payload.rol,
      activo: true,
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(privRef, {
      userId: uidSanitizado,
      email: recortarTexto(emailInterno, 180),
      updatedAt: serverTimestamp(),
    });
    if (payload.rol === 'Administrador') {
      batch.set(adminRef, {
        userId: uidSanitizado,
        grantedBy: currentAdminUid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();

    return {
      id: uidSanitizado,
      nombre,
      usuario,
      rol: payload.rol,
      activo: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uidSanitizado}`);
  }
}

export async function actualizarUsuarioFirestore(
  usuario: Pick<UsuarioWMS, 'id' | 'nombre' | 'usuario' | 'rol' | 'activo'>,
  currentAdminUid: string
): Promise<void> {
  const userRef = doc(db, 'users', usuario.id);
  const adminRef = doc(db, 'admins', usuario.id);
  try {
    await updateDoc(userRef, {
      nombre: recortarTexto(usuario.nombre, 120),
      usuario: recortarTexto(usuario.usuario, 80),
      rol: usuario.rol,
      activo: Boolean(usuario.activo),
      updatedAt: serverTimestamp(),
    });

    const adminSnap = await getDoc(adminRef);
    const debeSerAdmin = usuario.rol === 'Administrador' && usuario.activo;
    if (debeSerAdmin && !adminSnap.exists()) {
      await setDoc(adminRef, {
        userId: usuario.id,
        grantedBy: currentAdminUid,
        createdAt: serverTimestamp(),
      });
    } else if (!debeSerAdmin && adminSnap.exists() && usuario.id !== currentAdminUid) {
      await deleteDoc(adminRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${usuario.id}`);
  }
}

export async function eliminarUsuarioFirestore(
  userId: string,
  currentAdminUid: string
): Promise<void> {
  if (userId === currentAdminUid) {
    throw new Error('No puedes eliminar tu propia cuenta de administrador.');
  }
  try {
    const adminRef = doc(db, 'admins', userId);
    const adminSnap = await getDoc(adminRef);
    if (adminSnap.exists()) {
      await deleteDoc(adminRef);
    }
    const privRef = doc(db, 'users', userId, 'private', 'info');
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      await deleteDoc(privRef);
    }
    await deleteDoc(doc(db, 'users', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
  }
}
