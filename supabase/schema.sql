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

-- ---------------------------------------------------------------- perfiles de usuario (cuentas)
-- Al registrarse en Supabase Auth se crea automáticamente un perfil con los datos del formulario.
-- La contraseña NUNCA pasa por estas tablas: la guarda Supabase Auth (cifrada con hash).
create table if not exists perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  creado timestamptz not null default now(),
  email text not null default '' check (char_length(email) <= 120),
  nombre text not null default '' check (char_length(nombre) <= 60),
  apellido text not null default '' check (char_length(apellido) <= 60),
  telefono text not null default '' check (telefono = '' or telefono ~ '^\+?[0-9]{8,15}$'),
  direccion text not null default '' check (char_length(direccion) <= 200),
  terminos_version text not null default '' check (char_length(terminos_version) <= 10),
  producto_origen text not null default '' check (producto_origen in ('', 'cobraya', 'bitacorapro'))
);
alter table perfiles enable row level security;
drop policy if exists perfiles_select_propio on perfiles;
create policy perfiles_select_propio on perfiles for select to authenticated using (id = auth.uid());
drop policy if exists perfiles_update_propio on perfiles;
create policy perfiles_update_propio on perfiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke all on perfiles from anon, authenticated;
grant select on perfiles to authenticated;
grant update (nombre, apellido, telefono, direccion) on perfiles to authenticated;

create or replace function crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  j jsonb := to_jsonb(new);
  m jsonb := coalesce(j->'raw_user_meta_data', '{}'::jsonb);
  tel text := regexp_replace(coalesce(m->>'telefono', ''), '[^0-9+]', '', 'g');
begin
  insert into perfiles (id, email, nombre, apellido, telefono, direccion, terminos_version, producto_origen)
  values (
    new.id,
    left(coalesce(j->>'email', ''), 120),
    left(coalesce(m->>'nombre', ''), 60),
    left(coalesce(m->>'apellido', ''), 60),
    case when tel ~ '^\+?[0-9]{8,15}$' then tel else '' end,
    left(coalesce(m->>'direccion', ''), 200),
    left(coalesce(m->>'terminos_version', ''), 10),
    case when m->>'producto' in ('cobraya', 'bitacorapro') then m->>'producto' else '' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function crear_perfil() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function crear_perfil();

-- ---------------------------------------------------------------- licencias_app: prueba gratis + plan de pago (por cantidad de equipos en BitácoraPro)
-- Una fila por usuario y producto. La prueba empieza la PRIMERA vez que el usuario abre el producto (hora del servidor).
-- Nadie puede leer ni escribir esta tabla desde la app: solo la función mi_licencia(). El plan se activa a mano (ver abajo).
-- limite_equipos: tope de equipos del plan pagado (5, 20, 50 o lo cotizado). Vacío = 5. No aplica a CobraYa. Durante la prueba no hay tope.
create table if not exists licencias_app (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  prueba_inicio timestamptz not null default now(),
  plan_hasta date,
  nota text not null default '' check (char_length(nota) <= 200),
  primary key (user_id, producto)
);
alter table licencias_app add column if not exists limite_equipos int check (limite_equipos is null or (limite_equipos between 1 and 100000));
alter table licencias_app enable row level security;
revoke all on licencias_app from anon, authenticated;

-- Días en que cada cuenta abrió el producto (solo la fecha, hora de Venezuela). Sirve para saber cuántas cuentas están activas
-- (hoy / semana / mes) y si vuelven. No guarda qué hizo la persona. Cerrada a la app: solo la escribe mi_licencia().
create table if not exists aperturas (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  dia date not null,
  primary key (user_id, producto, dia)
);
alter table aperturas enable row level security;
revoke all on aperturas from anon, authenticated;

create or replace function mi_licencia(p_producto text)
returns json
language plpgsql security definer set search_path = public as $$
declare
  r licencias_app%rowtype;
begin
  if auth.uid() is null then
    raise exception 'no autenticado' using errcode = '28000';
  end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then
    raise exception 'producto inválido' using errcode = '22023';
  end if;
  insert into licencias_app (user_id, producto) values (auth.uid(), p_producto) on conflict do nothing;
  insert into aperturas (user_id, producto, dia) values (auth.uid(), p_producto, (now() at time zone 'America/Caracas')::date) on conflict do nothing;
  select * into r from licencias_app where user_id = auth.uid() and producto = p_producto;
  return json_build_object('prueba_inicio', r.prueba_inicio, 'plan_hasta', r.plan_hasta, 'limite_equipos', r.limite_equipos, 'ahora', now());
end $$;
revoke all on function mi_licencia(text) from public, anon, authenticated;
grant execute on function mi_licencia(text) to authenticated;

-- Para ACTIVAR un plan (después de recibir el pago), en SQL Editor. Cambia el correo, los días y el límite de equipos:
--   insert into licencias_app (user_id, producto, plan_hasta, limite_equipos)
--   select id, 'bitacorapro', current_date + 30, 20 from auth.users where email = 'cliente@correo.com'
--   on conflict (user_id, producto) do update set
--     plan_hasta = greatest(coalesce(licencias_app.plan_hasta, current_date), current_date) + 30,
--     limite_equipos = excluded.limite_equipos;
-- Planes: hasta 5 equipos = US$ 5 · hasta 20 = US$ 15 · hasta 50 = US$ 30 · más de 50 = cotizar (~US$ 0,60 por equipo). Pago anual: 10 meses por 12 (current_date + 365).
