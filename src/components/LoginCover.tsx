import { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, ShieldCheck, Users } from 'lucide-react';
import { auth, extraerMensajeError, googleProvider } from '../lib/firebase';
import { asegurarPerfilUsuario } from '../services/firebaseWms';
import type { SesionUsuario } from '../types/wms';

interface LoginCoverProps {
  onLoginSuccess: (sesion: SesionUsuario) => void;
  externalError?: string;
}

export function LoginCover({ onLoginSuccess, externalError }: LoginCoverProps) {
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const mensajeError = error || externalError || '';

  async function handleGoogleLogin() {
    setError('');
    setCargando(true);

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified) {
        await signOut(auth);
        setError('Tu cuenta de Google debe tener el correo verificado para acceder.');
        return;
      }

      const sesion = await asegurarPerfilUsuario(cred.user);
      onLoginSuccess(sesion);
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Inicio de sesión cancelado.');
      } else if (code === 'auth/popup-blocked') {
        setError('El navegador bloqueó la ventana de Google. Permite ventanas emergentes e intenta de nuevo.');
      } else {
        await signOut(auth).catch(() => {});
        setError(extraerMensajeError(err, 'No se pudo iniciar sesión con Google.'));
      }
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
              trazabilidad Kardex con sincronización instantánea para todo tu equipo operativo.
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
                Firebase en Tiempo Real
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Sincronización instantánea multiusuario respaldada por Cloud Firestore y control por roles.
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
        <div className="mx-auto w-full max-w-sm space-y-7">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Acceso corporativo
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Inicia sesión con tu cuenta de Google para operar el almacén en tiempo real junto con
              todo el equipo.
            </p>
          </div>

          {mensajeError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {mensajeError}
            </div>
          )}

          <button
            type="button"
            disabled={cargando}
            onClick={handleGoogleLogin}
            className="flex w-full items-center justify-center gap-3 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8.8 12 .8 7.4.8 3.5 3.4 1.6 7.2l3.6 2.8C6.1 7.2 8.8 5 12 5z"
              />
              <path
                fill="#4285F4"
                d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
              />
              <path
                fill="#FBBC05"
                d="M5.2 14.7c-.2-.8-.4-1.7-.4-2.7s.2-1.9.4-2.7L1.6 6.5C.6 8.2 0 10 0 12s.6 3.8 1.6 5.5l3.6-2.8z"
              />
              <path
                fill="#34A853"
                d="M12 23.2c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.2 0-5.9-2.2-6.8-5.1l-3.6 2.8c1.9 3.8 5.8 7 10.4 7z"
              />
            </svg>
            <span>{cargando ? 'Validando acceso...' : 'Continuar con Google'}</span>
            {!cargando && <ArrowRight className="h-4 w-4" />}
          </button>

          <div className="space-y-3 border-t border-slate-200 pt-5 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
              <p className="leading-relaxed">
                Cada integrante del equipo que ingrese con Google se sincroniza en vivo y puede
                recibir roles de <strong className="text-slate-900">Operador</strong>,{' '}
                <strong className="text-slate-900">Supervisor</strong> o{' '}
                <strong className="text-slate-900">Administrador</strong>.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <p className="leading-relaxed">
                Todos los movimientos de stock, picking, traslados y Kardex se guardan
                atómicamente en la nube con actualización inmediata entre usuarios.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
