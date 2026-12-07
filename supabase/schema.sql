-- CobraYa · esquema Supabase (Fase 2: respaldo y sincronización)
-- Ejecutar completo en: Supabase → SQL Editor → New query → Run.
-- Es idempotente: se puede volver a ejecutar sin romper datos.
-- Principios: cada fila pertenece a un negocio; un negocio pertenece a un usuario (auth.uid());
-- los IDs los genera el cliente (UUID) para poder crear ventas sin internet y sincronizar después.


-- ---------------------------------------------------------------- tablas

create table if not exists negocios (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 80),
  slug        text unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  config      jsonb not null default '{}'::jsonb,   -- igtf, whatsapp, moneda base, etc.
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists negocios_owner_idx on negocios(owner_id);

-- Licencias: SOLO lectura para el cliente. Las escribe el administrador (service_role / SQL Editor).
create table if not exists licencias (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  uuid not null references negocios(id) on delete cascade,
  plan        text not null default 'prueba' check (plan in ('prueba','basico','pro')),
  estado      text not null default 'activa' check (estado in ('activa','vencida','suspendida')),
  vence_el    date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists licencias_negocio_idx on licencias(negocio_id);

create table if not exists clientes (
  id          uuid primary key,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 80),
  telefono    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists clientes_negocio_idx on clientes(negocio_id);

create table if not exists productos (
  id          uuid primary key,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 80),
  precio_usd  numeric(14,2) not null check (precio_usd >= 0),
  costo_usd   numeric(14,2) check (costo_usd >= 0),   -- privado: nunca se expone en el catálogo público
  stock       numeric(14,3),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists productos_negocio_idx on productos(negocio_id);

create table if not exists ventas (
  id           uuid primary key,
  negocio_id   uuid not null references negocios(id) on delete cascade,
  cliente_id   uuid references clientes(id) on delete set null,
  dia          date not null,                          -- día local del negocio (no UTC)
  total_usd    numeric(14,2) not null check (total_usd >= 0),
  igtf_usd     numeric(14,2) not null default 0 check (igtf_usd >= 0),
  tasa         numeric(18,6) not null check (tasa > 0), -- Bs por USD usada al cobrar
  tasa_fuente  text not null check (tasa_fuente in ('bcv','paralelo','manual')),
  saldo_usd    numeric(14,2) not null default 0 check (saldo_usd >= 0), -- fiado pendiente, anclado en USD
  estado       text not null default 'activa' check (estado in ('activa','anulada')),
  nota         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists ventas_negocio_dia_idx on ventas(negocio_id, dia);
create index if not exists ventas_saldo_idx on ventas(negocio_id) where saldo_usd > 0 and estado = 'activa';

create table if not exists venta_items (
  id          uuid primary key,
  venta_id    uuid not null references ventas(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  producto_id uuid references productos(id) on delete set null,
  concepto    text not null,
  cantidad    numeric(14,3) not null check (cantidad > 0),
  precio_usd  numeric(14,2) not null check (precio_usd >= 0)
);
create index if not exists venta_items_venta_idx on venta_items(venta_id);

create table if not exists abonos (
  id          uuid primary key,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  cliente_id  uuid not null references clientes(id) on delete cascade,
  dia         date not null,
  tasa        numeric(18,6) not null check (tasa > 0),
  total_usd   numeric(14,2) not null check (total_usd > 0),
  estado      text not null default 'activo' check (estado in ('activo','anulado')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists abonos_negocio_idx on abonos(negocio_id, dia);

-- Qué parte de cada abono cubrió cada venta (FIFO).
create table if not exists abono_aplicaciones (
  id          uuid primary key,
  abono_id    uuid not null references abonos(id) on delete cascade,
  venta_id    uuid not null references ventas(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  monto_usd   numeric(14,2) not null check (monto_usd > 0)
);
create index if not exists abono_apl_abono_idx on abono_aplicaciones(abono_id);

-- Pagos con signo: positivo = entra a caja, negativo = vuelto entregado.
-- Cada pago pertenece a una venta O a un abono (exactamente uno).
create table if not exists pagos (
  id          uuid primary key,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  venta_id    uuid references ventas(id) on delete cascade,
  abono_id    uuid references abonos(id) on delete cascade,
  metodo      text not null check (metodo in ('pago_movil','efectivo_usd','efectivo_bs','zelle','usdt','punto')),
  moneda      text not null check (moneda in ('USD','VES')),
  monto       numeric(16,2) not null check (monto <> 0),  -- en la moneda del método; negativo = vuelto
  monto_usd   numeric(14,2) not null,
  referencia  text,
  created_at  timestamptz not null default now(),
  check ((venta_id is not null)::int + (abono_id is not null)::int = 1)
);
create index if not exists pagos_negocio_idx on pagos(negocio_id);
create index if not exists pagos_venta_idx on pagos(venta_id);
create index if not exists pagos_abono_idx on pagos(abono_id);

create table if not exists cierres (
  id          uuid primary key,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  dia         date not null,
  datos       jsonb not null,                           -- conteo físico, esperado y diferencias
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (negocio_id, dia)
);

-- ---------------------------------------------------------------- utilidades

create or replace function tc_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['negocios','licencias','clientes','productos','ventas','abonos','cierres'] loop
    execute format('drop trigger if exists tc_touch on %I', t);
    execute format('create trigger tc_touch before update on %I for each row execute function tc_touch_updated_at()', t);
  end loop;
end $$;

-- ¿El usuario autenticado es dueño de este negocio? (security definer evita recursión de RLS)
create or replace function es_dueno(p_negocio uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from negocios n where n.id = p_negocio and n.owner_id = auth.uid());
$$;
revoke all on function es_dueno(uuid) from public;
grant execute on function es_dueno(uuid) to authenticated;

-- Al crear un negocio se le da una licencia de prueba de 30 días (el cliente no puede crearla).
create or replace function tc_licencia_inicial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into licencias(negocio_id, plan, estado, vence_el)
  values (new.id, 'prueba', 'activa', current_date + 30);
  return new;
end $$;
drop trigger if exists tc_licencia_inicial on negocios;
create trigger tc_licencia_inicial after insert on negocios
  for each row execute function tc_licencia_inicial();

-- ---------------------------------------------------------------- RLS

alter table negocios           enable row level security;
alter table licencias          enable row level security;
alter table clientes           enable row level security;
alter table productos          enable row level security;
alter table ventas             enable row level security;
alter table venta_items        enable row level security;
alter table abonos             enable row level security;
alter table abono_aplicaciones enable row level security;
alter table pagos              enable row level security;
alter table cierres            enable row level security;

drop policy if exists negocios_sel on negocios;
drop policy if exists negocios_ins on negocios;
drop policy if exists negocios_upd on negocios;
drop policy if exists negocios_del on negocios;
create policy negocios_sel on negocios for select to authenticated using (owner_id = auth.uid());
create policy negocios_ins on negocios for insert to authenticated with check (owner_id = auth.uid());
create policy negocios_upd on negocios for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy negocios_del on negocios for delete to authenticated using (owner_id = auth.uid());

-- licencias: solo SELECT para el dueño; sin políticas de escritura = nadie del cliente puede escribir.
drop policy if exists licencias_sel on licencias;
create policy licencias_sel on licencias for select to authenticated using (es_dueno(negocio_id));

do $$
declare t text;
begin
  foreach t in array array['clientes','productos','ventas','venta_items','abonos','abono_aplicaciones','pagos','cierres'] loop
    execute format('drop policy if exists tc_all on %I', t);
    execute format('create policy tc_all on %I for all to authenticated using (es_dueno(negocio_id)) with check (es_dueno(negocio_id))', t);
  end loop;
end $$;

-- Permisos de tabla: el cliente nunca debe poder escribir licencias.
revoke all on licencias from anon, authenticated;
grant select on licencias to authenticated;

-- ---------------------------------------------------------------- catálogo público (link de pedido)

-- Devuelve solo lo seguro de mostrar (sin costos ni stock) a quien conozca el slug.
create or replace function catalogo_publico(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'nombre', n.nombre,
    'whatsapp', n.config->>'whatsapp',
    'productos', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'precio_usd', p.precio_usd) order by p.nombre)
      from productos p where p.negocio_id = n.id and p.activo
    ), '[]'::jsonb)
  )
  from negocios n
  where n.slug = lower(p_slug)
    and exists (select 1 from licencias l where l.negocio_id = n.id and l.estado = 'activa'
                and (l.vence_el is null or l.vence_el >= current_date));
$$;
revoke all on function catalogo_publico(text) from public;
grant execute on function catalogo_publico(text) to anon, authenticated;

-- ---------------------------------------------------------------- registro de interesados (landing)
-- La landing pública solo puede INSERTAR. Nadie sin sesión puede leer, cambiar ni borrar registros.
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  creado timestamptz not null default now(),
  producto text not null default 'cobraya' check (producto in ('cobraya','bitacorapro')),
  nombre text not null check (char_length(nombre) between 2 and 80),
  negocio text not null check (char_length(negocio) between 2 and 80),
  tipo text check (tipo is null or char_length(tipo) <= 40),
  telefono text not null check (telefono ~ '^\+?[0-9]{8,15}$'),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' and char_length(email) <= 120),
  consentimiento boolean not null check (consentimiento),
  terminos_version text not null default '1.0' check (char_length(terminos_version) <= 10),
  estado text not null default 'nuevo'
);
alter table leads enable row level security;
drop policy if exists leads_insert_publico on leads;
create policy leads_insert_publico on leads for insert to anon with check (consentimiento and estado = 'nuevo');
revoke all on leads from anon, authenticated;
grant insert (producto, nombre, negocio, tipo, telefono, email, consentimiento, terminos_version) on leads to anon;
-- Para bases ya creadas con la versión anterior de la tabla:
alter table leads add column if not exists terminos_version text not null default '1.0';
