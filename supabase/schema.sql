-- =============================================================================
-- WMS CLOUD CORPORATIVO — ESQUEMA POSTGRESQL PARA SUPABASE
-- Arquitectura: Almacén Unificado Multicliente (sin separación por empresa)
-- Todos los clientes comparten las mismas bodegas y ubicaciones con control
-- estricto de stock por cliente, SKU, ubicación y estado de almacén.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. PERFILES DE USUARIO (vinculados a auth.users de Supabase)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  usuario text not null unique,
  rol text not null default 'Operador' check (rol in ('Administrador', 'Supervisor', 'Operador')),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. MAESTROS OPERATIVOS (Almacén Único Multicliente)
-- -----------------------------------------------------------------------------
create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  ruc text not null default '',
  nombre text not null,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.transportes (
  id uuid primary key default gen_random_uuid(),
  placa text not null unique,
  tipo text not null,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.almacenes_estados (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nombre text not null unique,
  permite_despacho boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.bodegas (
  codigo text primary key,
  nombre text not null,
  tipo text not null check (tipo in ('RACKS', 'PISO')),
  eje1 integer not null check (eje1 > 0),
  eje2 integer not null check (eje2 > 0),
  altura integer not null default 0 check (altura >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.ubicaciones (
  id text primary key,
  bodega text not null references public.bodegas(codigo) on delete cascade,
  tipo text not null check (tipo in ('RACKS', 'PISO')),
  eje1 text not null,
  eje2 text not null,
  altura text,
  nivel text not null default 'BAJO' check (nivel in ('BAJO', 'ALTO')),
  bloqueada boolean not null default false,
  movimientos integer not null default 0 check (movimientos >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_ubicaciones_bodega on public.ubicaciones(bodega);

create table if not exists public.productos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  cod_adic text not null default '',
  descripcion text not null,
  um text not null check (um in ('UND', 'CAJA', 'PAQ', 'KG', 'LT')),
  barra text not null default '',
  familia text not null default '',
  huella_unidad jsonb not null default '{"alto":0,"ancho":0,"largo":0,"peso":0,"m3":0}'::jsonb,
  huella_caja jsonb not null default '{"alto":0,"ancho":0,"largo":0,"peso":0,"m3":0,"und":1}'::jsonb,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. INVENTARIO UNIFICADO (Stock por Ubicación + Cliente + Producto + Estado)
-- -----------------------------------------------------------------------------
create table if not exists public.inventario (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id text not null references public.ubicaciones(id) on delete restrict,
  cliente_id uuid not null references public.clientes(id) on delete restrict,
  cliente_nombre text not null,
  codigo text not null references public.productos(codigo) on delete restrict,
  cod_adic text not null default '',
  descripcion text not null,
  um text not null,
  almacen_estado text not null,
  cantidad numeric(14, 2) not null default 0 check (cantidad >= 0),
  volumen_unitario numeric(12, 6) not null default 0 check (volumen_unitario >= 0),
  volumen_total numeric(14, 4) not null default 0 check (volumen_total >= 0),
  updated_at timestamptz not null default now(),
  constraint uq_inventario_slot unique (ubicacion_id, cliente_id, codigo, um, almacen_estado)
);

create index if not exists idx_inventario_cliente on public.inventario(cliente_id);
create index if not exists idx_inventario_ubicacion on public.inventario(ubicacion_id);

-- -----------------------------------------------------------------------------
-- 4. PEDIDOS, DESPACHOS Y TRASLADOS
-- -----------------------------------------------------------------------------
create sequence if not exists public.seq_orden_recepcion start 1;
create sequence if not exists public.seq_orden_pedido start 1;
create sequence if not exists public.seq_orden_despacho start 1;
create sequence if not exists public.seq_orden_traslado start 1;

create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  orden text not null unique,
  fecha date not null,
  cliente_id uuid not null references public.clientes(id) on delete restrict,
  cliente_nombre text not null,
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'DESPACHADO', 'ANULADO')),
  observaciones text not null default '',
  guia_despacho text,
  transporte_despacho text,
  fecha_despacho date,
  orden_despacho text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.pedido_items (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  ubicacion_id text not null references public.ubicaciones(id) on delete restrict,
  codigo text not null,
  cod_adic text not null default '',
  descripcion text not null,
  um text not null,
  almacen_estado text not null,
  cantidad numeric(14, 2) not null check (cantidad > 0),
  volumen_unitario numeric(12, 6) not null default 0 check (volumen_unitario >= 0),
  volumen_total numeric(14, 4) not null default 0 check (volumen_total >= 0)
);

create index if not exists idx_pedido_items_pedido on public.pedido_items(pedido_id);

-- -----------------------------------------------------------------------------
-- 5. KARDEX DE MOVIMIENTOS (Trazabilidad completa Ingresos, Salidas y Traslados)
-- -----------------------------------------------------------------------------
create table if not exists public.kardex (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  tipo_movimiento text not null check (tipo_movimiento in ('INGRESO', 'SALIDA', 'TRASLADO')),
  orden text not null,
  guia text not null,
  cliente_id uuid references public.clientes(id) on delete set null,
  cliente_nombre text not null,
  transporte text not null default '',
  ubicacion_origen text,
  ubicacion_id text not null references public.ubicaciones(id) on delete restrict,
  codigo text not null,
  cod_adic text not null default '',
  descripcion text not null,
  um text not null,
  almacen text not null,
  cantidad numeric(14, 2) not null check (cantidad > 0),
  volumen_unitario numeric(12, 6) not null default 0 check (volumen_unitario >= 0),
  volumen_total numeric(14, 4) not null default 0 check (volumen_total >= 0),
  observaciones text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_kardex_fecha on public.kardex(fecha desc);
create index if not exists idx_kardex_cliente on public.kardex(cliente_id);
create index if not exists idx_kardex_codigo on public.kardex(codigo);

-- -----------------------------------------------------------------------------
-- 5B. INVENTARIOS Y CONTEOS CÍCLICOS ASIGNADOS A OPERARIOS
-- -----------------------------------------------------------------------------
create sequence if not exists public.seq_orden_inventario start 1;

create table if not exists public.ordenes_inventario (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  fecha date not null,
  tipo text not null check (tipo in ('UBICACIONES', 'SKU')),
  nivel_filtro text not null default 'BAJO' check (nivel_filtro in ('BAJO', 'ALTO', 'TODOS')),
  criterios jsonb not null default '[]'::jsonb,
  operario_id text not null,
  operario_nombre text not null,
  asignado_por text not null,
  asignado_rol text not null check (asignado_rol in ('Administrador', 'Supervisor', 'Operador')),
  estado text not null default 'ASIGNADO' check (estado in ('ASIGNADO', 'EN_PROCESO', 'COMPLETADO', 'ANULADO')),
  ajuste_aplicado boolean not null default false,
  observaciones text not null default '',
  fecha_completado date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.orden_inventario_items (
  id uuid primary key default gen_random_uuid(),
  orden_inventario_id uuid not null references public.ordenes_inventario(id) on delete cascade,
  ubicacion_id text not null references public.ubicaciones(id) on delete restrict,
  cliente_id uuid references public.clientes(id) on delete set null,
  cliente_nombre text not null default '',
  codigo text not null,
  cod_adic text not null default '',
  descripcion text not null default '',
  um text not null default 'UND',
  almacen_estado text not null default 'Disponible',
  stock_sistema numeric(14, 2) not null default 0,
  stock_contado numeric(14, 2),
  diferencia numeric(14, 2),
  volumen_unitario numeric(12, 6) not null default 0,
  volumen_sistema numeric(14, 4) not null default 0,
  volumen_contado numeric(14, 4),
  observacion text not null default ''
);

create index if not exists idx_orden_inv_items_orden on public.orden_inventario_items(orden_inventario_id);
create index if not exists idx_ordenes_inv_operario on public.ordenes_inventario(operario_id);

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.clientes enable row level security;
alter table public.transportes enable row level security;
alter table public.almacenes_estados enable row level security;
alter table public.bodegas enable row level security;
alter table public.ubicaciones enable row level security;
alter table public.productos enable row level security;
alter table public.inventario enable row level security;
alter table public.pedidos enable row level security;
alter table public.pedido_items enable row level security;
alter table public.kardex enable row level security;
alter table public.ordenes_inventario enable row level security;
alter table public.orden_inventario_items enable row level security;

create or replace function public.es_usuario_activo()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and activo = true
  );
$$;

create or replace function public.es_administrador()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and rol = 'Administrador' and activo = true
  );
$$;

create or replace function public.es_supervisor_o_admin()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and rol in ('Administrador', 'Supervisor') and activo = true
  );
$$;

-- Políticas de lectura y escritura para personal autenticado y activo del almacén
create policy "profiles_select_auth" on public.profiles
  for select to authenticated using (auth.uid() = id or public.es_supervisor_o_admin());

create policy "profiles_admin_all" on public.profiles
  for all to authenticated using (public.es_administrador()) with check (public.es_administrador());

create policy "clientes_rw_activo" on public.clientes
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "transportes_rw_activo" on public.transportes
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "almacenes_estados_rw_activo" on public.almacenes_estados
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "bodegas_rw_activo" on public.bodegas
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "ubicaciones_rw_activo" on public.ubicaciones
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "productos_rw_activo" on public.productos
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "inventario_rw_activo" on public.inventario
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "pedidos_rw_activo" on public.pedidos
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "pedido_items_rw_activo" on public.pedido_items
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "kardex_rw_activo" on public.kardex
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "ordenes_inv_select_activo" on public.ordenes_inventario
  for select to authenticated using (public.es_usuario_activo());

create policy "ordenes_inv_insert_sup_admin" on public.ordenes_inventario
  for insert to authenticated with check (public.es_supervisor_o_admin());

create policy "ordenes_inv_update_activo" on public.ordenes_inventario
  for update to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

create policy "ordenes_inv_delete_sup_admin" on public.ordenes_inventario
  for delete to authenticated using (public.es_supervisor_o_admin());

create policy "orden_inv_items_rw_activo" on public.orden_inventario_items
  for all to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

-- -----------------------------------------------------------------------------
-- 7. DATOS BASE DE ESTADOS DE ALMACÉN
-- -----------------------------------------------------------------------------
insert into public.almacenes_estados (codigo, nombre, permite_despacho)
values
  ('DISP', 'Disponible', true),
  ('CUAR', 'Cuarentena', false),
  ('DANA', 'Dañado', false)
on conflict (codigo) do nothing;
