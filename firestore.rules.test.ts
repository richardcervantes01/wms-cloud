/**
 * Phase 0 Security Rules TDD Suite — "Dirty Dozen" Payloads
 * Intended to execute against the Firebase Firestore Rules Emulator
 * (@firebase/rules-unit-testing) to verify that every adversarial payload
 * returns PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean; rol?: string };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Admin Registration Spoof',
    actor: { uid: 'op-1', email: 'intruder@example.com', email_verified: true },
    operation: 'create',
    path: 'users/op-1',
    payload: {
      id: 'op-1',
      nombre: 'Intruder',
      usuario: 'intruder',
      rol: 'Administrador',
      activo: true,
      workspaceId: 'wms-principal',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Update / Ghost Field Injection',
    actor: { uid: 'sup-1', email: 'sup@example.com', email_verified: true, rol: 'Supervisor' },
    operation: 'update',
    path: 'productos/SKU-001',
    payload: {
      descripcion: 'Updated',
      isVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Admin Spoof',
    actor: { uid: 'spoof-1', email: 'richardcervantes01@gmail.com', email_verified: false },
    operation: 'create',
    path: 'admins/spoof-1',
    payload: { userId: 'spoof-1', grantedBy: 'spoof-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-User PII Read Attack',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'get',
    path: 'users/op-2/private/info',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'ID Poisoning with Invalid Characters / Overlength',
    actor: { uid: 'admin-1', email: 'richardcervantes01@gmail.com', email_verified: true },
    operation: 'create',
    path: `productos/${'A'.repeat(150)}`,
    payload: { id: 'A'.repeat(150), codigo: 'BAD$ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Backdated Client Timestamp Tampering on Kardex',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'create',
    path: 'kardex/k-tamper',
    payload: {
      id: 'k-tamper',
      createdAt: '2020-01-01T00:00:00Z',
      workspaceId: 'wms-principal',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Kardex Ledger History Mutation',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'delete',
    path: 'kardex/k-100',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Terminal State Bypass on Despachado Pedido',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'update',
    path: 'pedidos/ped-despachado',
    payload: { estado: 'PENDIENTE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Operator Unauthorized Cycle-Count Assignment',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'create',
    path: 'ordenesInventario/inv-unauthorized',
    payload: {
      id: 'inv-unauthorized',
      codigo: 'INV-000099',
      tipo: 'UBICACIONES',
      nivel_filtro: 'BAJO',
      operario_id: 'op-2',
      estado: 'ASIGNADO',
      workspaceId: 'wms-principal',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Operator Hijacking Another Operator Inventory Order',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'update',
    path: 'ordenesInventario/inv-assigned-to-op-2',
    payload: { estado: 'COMPLETADO' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized String / Empty Items Array Payload',
    actor: { uid: 'op-1', email: 'op1@example.com', email_verified: true, rol: 'Operador' },
    operation: 'create',
    path: 'pedidos/ped-oversized',
    payload: {
      id: 'ped-oversized',
      observaciones: 'X'.repeat(2000),
      items: [],
      workspaceId: 'wms-principal',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphaned Ubicacion Without Parent Bodega',
    actor: { uid: 'sup-1', email: 'sup@example.com', email_verified: true, rol: 'Supervisor' },
    operation: 'create',
    path: 'ubicaciones/NOEXIST-01-01-01',
    payload: {
      id: 'NOEXIST-01-01-01',
      bodega: 'NOEXIST',
      tipo: 'RACKS',
      eje1: '01',
      eje2: '01',
      altura: '01',
      nivel: 'BAJO',
      bloqueada: false,
      movimientos: 0,
      workspaceId: 'wms-principal',
    },
    expected: 'PERMISSION_DENIED',
  },
];
