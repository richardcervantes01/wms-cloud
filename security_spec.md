# WMS Cloud Corporativo — Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Admin-Provisioned Access & Verified Admin Bootstrap**: Unauthenticated requests are unconditionally rejected. Bootstrapping as the initial owner (`richardcervantes01@gmail.com`) strictly requires `request.auth.token.email_verified == true`. All employee accounts (username/password) must be explicitly provisioned by an Administrator into `/users/{userId}` with `activo == true`; self-registration into `/users/{userId}` is forbidden.
2. **Role Privilege Isolation**: Only an Administrator (`isAdmin()`) may create `/users/{userId}`, modify `rol` or `activo`, or manage `/admins/{userId}`. An unverified or non-admin caller can never create a profile or grant themselves privileges.
3. **PII Isolation (Split Collection)**: Private user email/login identifiers are stored exclusively in `/users/{userId}/private/info` and are readable/writable only by `request.auth.uid == userId` or `isAdmin()`. Public operational staff profiles in `/users/{userId}` contain zero PII.
4. **Workspace Integrity & Anti-Orphan Writes**: Every warehouse document belongs strictly to `workspaceId == 'wms-principal'`, uses validated regex IDs (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), enforces strict `hasAll` + `hasOnly` key allowlists, enforces string `.size()` limits, and uses server timestamps (`request.time`).
5. **Relational Consistency**: Creating a `Ubicacion` requires its parent `Bodega` to exist (`existsAfter`). Creating an `InventarioItem` requires its `Ubicacion` and `Cliente` to exist (`existsAfter`).
6. **Immutable Audit Ledger (`kardex`)**: Kardex movements are append-only (`create` only for active warehouse users); `update` and `delete` are forbidden for non-admin users to protect inventory traceability.
7. **Terminal State Locking**:
   - A `Pedido` in `DESPACHADO` or `ANULADO` state cannot be modified by non-admin users.
   - An `OrdenInventario` in `ANULADO` state or with `ajuste_aplicado == true` cannot be modified by non-admin users.
   - Only `Administrador` or `Supervisor` can create, annul, or apply stock adjustments on `OrdenInventario`; assigned `Operador` users may only update counting fields (`items`, `estado`, `fecha_completado`, `updatedAt`) on orders assigned to them.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unauthorized Self-Registration Spoof**: Non-admin user tries to create `/users/{uid}` with any role (`Operador` or `Administrador`).
2. **Ghost Field / Shadow Update**: Authenticated user sends extra key `isVerified: true` or `shadowFlag: 1` when creating/updating a `Producto`.
3. **Email Spoofing Without Verification**: Token carries admin email but `email_verified: false` attempting to write `/admins/{uid}`.
4. **Cross-User PII Read**: Operator A attempts `get` on `/users/{operatorB}/private/info`.
5. **ID Poisoning**: Creating a document with a 200-character or invalid-character ID (`/productos/bad$id!...`).
6. **Client Timestamp Tampering**: Creating a `KardexMovimiento` with a backdated client timestamp instead of `request.time`.
7. **Kardex History Tampering**: Operator attempts `update` or `delete` on an existing `/kardex/{id}` document.
8. **Terminal State Bypass on Pedido**: Operator attempts to revert a `DESPACHADO` `Pedido` back to `PENDIENTE`.
9. **Operator Unauthorized Inventory Creation**: `Operador` attempts to create an `/ordenesInventario/{id}` document (restricted to Supervisor/Admin).
10. **Operator Hijacking Another Operator's Count**: Operator A attempts to update `items` on an `OrdenInventario` assigned to Operator B.
11. **Oversized Array / Denial-of-Wallet**: Submitting a `Pedido` with `items.size() > 100` or empty `items: []`, or a 2,000-character `descripcion`.
12. **Orphaned Location Write**: Creating a `Ubicacion` referencing a non-existent `bodega: "NO-EXISTE"`.
