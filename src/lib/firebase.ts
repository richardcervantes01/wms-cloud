import { deleteApp, initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, signOut as firebaseSignOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_ID = 'wms-principal';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'richardcervantes01@gmail.com';
export const WMS_EMAIL_DOMAIN = 'wmscloud.app';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export function normalizarUsuarioLogin(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 60);
}

export function resolverEmailAuth(usuarioOCorreo: string): string {
  const limpio = String(usuarioOCorreo || '').trim().toLowerCase();
  if (limpio.includes('@')) return limpio;
  const usuario = normalizarUsuarioLogin(limpio);
  return usuario ? `${usuario}@${WMS_EMAIL_DOMAIN}` : '';
}

/**
 * Crea una cuenta en Firebase Auth (Correo/Contraseña) usando una instancia secundaria temporal
 * para no cerrar ni alterar la sesión activa del Administrador.
 */
export async function crearCuentaAuthSecundaria(email: string, password: string): Promise<string> {
  const appName = `wms-admin-provision-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    await firebaseSignOut(secondaryAuth).catch(() => {});
    return uid;
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function extraerMensajeError(error: unknown, fallback = 'Ocurrió un error inesperado.'): string {
  if (!(error instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(error.message) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string') {
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'No tienes permisos suficientes en Firebase para realizar esta acción.';
      }
      return parsed.error;
    }
  } catch {
    // Plain Error message
  }
  return error.message || fallback;
}

export function sanitizarId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  if (cleaned.length > 0) return cleaned;
  return `${fallbackPrefix}-${Date.now()}`;
}

export function recortarTexto(raw: string | null | undefined, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
