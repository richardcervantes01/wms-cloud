import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, User, Users } from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  extraerMensajeError,
  resolverEmailAuth,
} from '../lib/firebase';
import { asegurarPerfilUsuario } from '../services/firebaseWms';
import type { SesionUsuario } from '../types/wms';

interface LoginCoverProps {
  onLoginSuccess: (sesion: SesionUsuario) => void;
  externalError?: string;
}

type ModoAcceso = 'login' | 'setup-admin';

function traducirErrorAuth(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-email'
  ) {
    return 'Usuario o contraseña incorrectos.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Activa el proveedor "Correo electrónico/Contraseña" en Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Demasiados intentos fallidos. Espera unos minutos e intenta nuevamente.';
  }
  if (code === 'auth/weak-password') {
    return 'La contraseña debe tener al menos 6 caracteres.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Esta cuenta administrador ya existe. Usa el botón inferior para recibir un enlace y definir tu contraseña.';
  }
  return extraerMensajeError(err, 'No se pudo iniciar sesión.');
}

export function LoginCover({ onLoginSuccess, externalError }: LoginCoverProps) {
  const [modo, setModo] = useState<ModoAcceso>('login');
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarPass, setMostrarPass] = useState(false);

  // Estado para activación inicial del primer Administrador
  const [adminEmail, setAdminEmail] = useState(BOOTSTRAPPED_ADMIN_EMAIL);
  const [adminPass, setAdminPass] = useState('');
  const [adminPassConfirm, setAdminPassConfirm] = useState('');
  const [mostrarResetAdmin, setMostrarResetAdmin] = useState(false);

  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [cargando, setCargando] = useState(false);

  const mensajeError = error || externalError || '';

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setAviso('');

    const emailAuth = resolverEmailAuth(usuario);
    if (!emailAuth || !password) {
      setError('Ingresa tu usuario y contraseña.');
      return;
    }

    setCargando(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, emailAuth, password);
      const sesion = await asegurarPerfilUsuario(cred.user);
      onLoginSuccess(sesion);
    } catch (err: unknown) {
      await signOut(auth).catch(() => {});
      setError(traducirErrorAuth(err));
    } finally {
      setCargando(false);
    }
  }

  async function handleCrearAdminInicial(e: FormEvent) {
    e.preventDefault();
    setError('');
    setAviso('');
    setMostrarResetAdmin(false);

    const correo = adminEmail.trim().toLowerCase();
    if (!correo || !correo.includes('@')) {
      setError('Ingresa un correo válido para el Administrador principal.');
      return;
    }
    if (adminPass.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (adminPass !== adminPassConfirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setCargando(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, correo, adminPass);
      await sendEmailVerification(cred.user);
      await signOut(auth);
      setAdminPass('');
      setAdminPassConfirm('');
      setUsuario(correo);
      setModo('login');
      setAviso(
        `Cuenta Administrador creada. Revisa tu bandeja de entrada en ${correo}, haz clic en el enlace de verificación y luego ingresa con tu contraseña.`
      );
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        setMostrarResetAdmin(true);
      }
      setError(traducirErrorAuth(err));
    } finally {
      setCargando(false);
    }
  }

  async function handleEnviarResetPassword() {
    const correo = adminEmail.trim().toLowerCase();
    if (!correo || !correo.includes('@')) {
      setError('Ingresa el correo del Administrador para recibir el enlace.');
      return;
    }
    setError('');
    setAviso('');
    setCargando(true);
    try {
      await sendPasswordResetEmail(auth, correo);
      setMostrarResetAdmin(false);
      setUsuario(correo);
      setModo('login');
      setAviso(
        `Enviamos un enlace a ${correo} para definir o restablecer tu contraseña. Al completarlo, ingresa aquí con tu correo y contraseña.`
      );
    } catch (err: unknown) {
      setError(traducirErrorAuth(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-white lg:grid lg:grid-cols-12">
      {/* ================================================================= */}
      {/* PANEL IZQUIERDO EJECUTIVO (7 COLUMNAS)                            */}
      {/* ================================================================= */}
      <section className="exec-blueprint-grid relative flex flex-col justify-between bg-[#0B1220] px-8 py-10 text-white sm:px-12 lg:col-span-7 lg:px-16 lg:py-14">
        {/* Marca Corporativa */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-sky-400">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3L4 7.5v9L12 21l8-4.5v-9L12 3z" />
                <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
              </svg>
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              WMS Cloud Corporativo
            </span>
          </div>
          <span className="hidden text-xs font-medium text-slate-400 sm:inline">
            Almacén Unificado Multicliente
          </span>
        </header>

        {/* Propuesta de Valor Ejecutiva + Diagrama Arquitectónico */}
        <div className="my-12 space-y-10 lg:my-0">
          <div className="max-w-xl space-y-4">
            <p className="text-xs font-semibold tracking-wider text-sky-400">
              Plataforma de Gestión Logística en Tiempo Real
            </p>
            <h1 className="font-display text-balance text-3xl font-bold leading-[1.15] tracking-tight text-white sm:text-4xl xl:text-[2.75rem]">
              Control operativo unificado para todos tus clientes en un solo almacén.
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              Centraliza recepciones, reservas de pedidos, traslados, conteos cíclicos, despachos y
              trazabilidad Kardex con usuarios y permisos administrados por tu empresa.
            </p>
          </div>

          {/* Esquema Arquitectónico de Almacén */}
          <div className="max-w-xl rounded-xl border border-slate-800 bg-[#0F172A]/90 p-5">
            <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5 text-xs">
              <span className="font-medium text-slate-200">
                Arquitectura de Almacén Unificado
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                Racks B01 · Piso B02 · Multiusuario
              </span>
            </div>
            <svg
              viewBox="0 0 540 132"
              className="h-auto w-full"
              role="img"
              aria-label="Diagrama esquemático de ubicaciones de almacén en racks y piso"
            >
              <text x="8" y="16" fill="#94a3b8" fontSize="10" fontFamily="IBM Plex Mono, monospace">
                B01 · RACKS DE ALTA DENSIDAD
              </text>
              <g transform="translate(8, 26)">
                {[0, 1, 2, 3, 4, 5].map((col) =>
                  [0, 1, 2].map((row) => {
                    const occupied =
                      (col === 0 && row >= 1) ||
                      (col === 1 && row === 2) ||
                      (col === 2 && row === 1) ||
                      (col === 3 && row >= 1) ||
                      (col === 4 && row === 2) ||
                      (col === 5 && row === 2);
                    const highlight = col === 0 && row === 2;
                    return (
                      <rect
                        key={`r-${col}-${row}`}
                        x={col * 44}
                        y={row * 26}
                        width="38"
                        height="20"
                        rx="3"
                        fill={highlight ? '#0284c7' : occupied ? '#1e3a5f' : '#111827'}
                        stroke={highlight ? '#38bdf8' : occupied ? '#334155' : '#1e293b'}
                        strokeWidth="1"
                      />
                    );
                  })
                )}
              </g>

              <line x1="292" y1="14" x2="292" y2="112" stroke="#1e293b" strokeWidth="1" />

              <text x="312" y="16" fill="#94a3b8" fontSize="10" fontFamily="IBM Plex Mono, monospace">
                B02 · ZONA PISO MULTICLIENTE
              </text>
              <g transform="translate(312, 26)">
                {[0, 1, 2, 3].map((col) =>
                  [0, 1].map((row) => {
                    const active = (col === 0 && row === 0) || (col === 1 && row === 0) || (col === 2 && row === 1);
                    return (
                      <g key={`p-${col}-${row}`}>
                        <rect
                          x={col * 54}
                          y={row * 40}
                          width="46"
                          height="32"
                          rx="3"
                          fill={active ? '#0f2942' : '#111827'}
                          stroke={active ? '#0ea5e9' : '#1e293b'}
                          strokeWidth="1"
                        />
                        <text
                          x={col * 54 + 23}
                          y={row * 40 + 19}
                          textAnchor="middle"
                          fill={active ? '#bae6fd' : '#475569'}
                          fontSize="8.5"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {`0${row + 1}-0${col + 1}`}
                        </text>
                      </g>
                    );
                  })
                )}
              </g>

              <line x1="8" y1="116" x2="528" y2="116" stroke="#1e293b" strokeWidth="1" />
              <text x="8" y="128" fill="#64748b" fontSize="9" fontFamily="Public Sans, sans-serif">
                Trazabilidad exacta por Cliente · Código SKU · Ubicación · Volumen m³ · Kardex en Vivo
              </text>
            </svg>
          </div>

          {/* Pilares Ejecutivos */}
          <div className="grid max-w-xl grid-cols-1 gap-6 border-t border-slate-800 pt-6 sm:grid-cols-3">
            <div>
              <h2 className="font-display text-xs font-semibold text-white">
                Clientes Consolidados
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Todos los clientes coexisten en las mismas bodegas con control exacto de inventario y volumen m³.
              </p>
            </div>
            <div>
              <h2 className="font-display text-xs font-semibold text-white">
                Ciclo Completo WMS
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Recepción, picking Nivel Bajo/Alto, traslados, conteos cíclicos, despacho y mapa de calor.
              </p>
            </div>
            <div>
              <h2 className="font-display text-xs font-semibold text-white">
                Accesos por Rol
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Usuarios creados por el Administrador con credenciales propias y sincronización en vivo.
              </p>
            </div>
          </div>
        </div>

        {/* Pie corporativo discreto */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-6 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} WMS Cloud Corporativo</span>
          <span>Operación Escritorio y Móvil en Vivo</span>
        </footer>
      </section>

      {/* ================================================================= */}
      {/* PANEL DERECHO DE ACCESO CORPORATIVO (5 COLUMNAS)                  */}
      {/* ================================================================= */}
      <section className="flex flex-col justify-center bg-white px-8 py-12 sm:px-12 lg:col-span-5 lg:px-16">
        <div className="mx-auto w-full max-w-sm space-y-6">
          {modo === 'login' ? (
            <>
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  Acceso corporativo
                </h2>
                <p className="text-sm leading-relaxed text-slate-600">
                  Ingresa con el usuario y contraseña asignados por el Administrador del almacén.
                </p>
              </div>

              {aviso && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                  {aviso}
                </div>
              )}

              {mensajeError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {mensajeError}
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Usuario o correo
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={usuario}
                      onChange={(e) => setUsuario(e.target.value)}
                      placeholder="ej. cperez o admin"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={mostrarPass ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarPass((v) => !v)}
                      aria-label={mostrarPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                    >
                      {mostrarPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={cargando}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  <span>{cargando ? 'Validando acceso...' : 'Ingresar al WMS'}</span>
                  {!cargando && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAviso('');
                    setMostrarResetAdmin(false);
                    setModo('setup-admin');
                  }}
                  className="inline-flex items-center gap-1.5 font-semibold text-sky-700 hover:text-sky-900"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>¿Primera vez? Configurar cuenta Administrador</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  Configurar Administrador
                </h2>
                <p className="text-sm leading-relaxed text-slate-600">
                  Define una contraseña para el correo propietario del WMS. Luego podrás crear
                  usuarios internos desde <strong>Configuración → Usuarios</strong>.
                </p>
              </div>

              {mensajeError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {mensajeError}
                </div>
              )}

              <form onSubmit={handleCrearAdminInicial} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Correo del Administrador principal
                  </label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Nueva contraseña (mínimo 6 caracteres)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPass}
                    onChange={(e) => setAdminPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Confirmar contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPassConfirm}
                    onChange={(e) => setAdminPassConfirm(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={cargando}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  <span>{cargando ? 'Creando cuenta...' : 'Crear acceso Administrador'}</span>
                  {!cargando && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <div className="space-y-2 border-t border-slate-200 pt-4 text-xs">
                <button
                  type="button"
                  disabled={cargando}
                  onClick={handleEnviarResetPassword}
                  className={`block w-full rounded-lg border px-3 py-2 text-center font-semibold transition ${
                    mostrarResetAdmin
                      ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Ya tengo cuenta · Enviar correo para definir/restablecer contraseña
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAviso('');
                    setModo('login');
                  }}
                  className="block w-full pt-1 text-center font-semibold text-slate-500 hover:text-slate-900"
                >
                  Volver al inicio de sesión
                </button>
              </div>
            </>
          )}

          <div className="space-y-3 border-t border-slate-200 pt-5 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
              <p className="leading-relaxed">
                No se requiere Gmail: el Administrador crea cada usuario y asigna permisos de{' '}
                <strong className="text-slate-900">Operador</strong>,{' '}
                <strong className="text-slate-900">Supervisor</strong> o{' '}
                <strong className="text-slate-900">Administrador</strong>.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <p className="leading-relaxed">
                Cada movimiento de stock, picking, traslado y Kardex se sincroniza en vivo con
                control de cuentas activas en Firebase.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
