
-- ================================================================ CAPAS DE DATOS, PANEL, CONFIANZA Y ALIANZAS
-- Principios: (1) el usuario decide (opt-in, revocable); (2) solo se guardan TOTALES por día: nada de nombres de clientes,
-- teléfonos, productos ni montos por venta; (3) los clientes de la app solo pueden usar las funciones de abajo, nunca las tablas;
-- (4) todo lo "de administrador" (paneles, aliados, referidos) queda cerrado a la app: se ve desde el panel de Supabase.

-- ---------------------------------------------------------------- 1. consentimientos
create table if not exists consentimientos (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  compartir_datos boolean not null default false,  -- autoriza enviar el resumen diario
  ofertas boolean not null default false,          -- autoriza que aliados financieros le contacten (requiere compartir_datos)
  version text not null default '' check (char_length(version) <= 10),
  actualizado timestamptz not null default now(),
  primary key (user_id, producto),
  check (not ofertas or compartir_datos)
);
alter table consentimientos enable row level security;
revoke all on consentimientos from anon, authenticated;

-- ---------------------------------------------------------------- 2. resumen diario (solo agregados)
create table if not exists resumen_diario (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  dia date not null,
  ventas_n int not null default 0 check (ventas_n between 0 and 100000),
  ventas_usd numeric(14,2) not null default 0 check (ventas_usd between 0 and 100000000),
  fiado_nuevo_usd numeric(14,2) not null default 0 check (fiado_nuevo_usd between 0 and 100000000),
  abonos_n int not null default 0 check (abonos_n between 0 and 100000),
  abonos_usd numeric(14,2) not null default 0 check (abonos_usd between 0 and 100000000),
  fiado_pendiente_usd numeric(14,2) check (fiado_pendiente_usd is null or fiado_pendiente_usd between 0 and 100000000),
  clientes_deuda int check (clientes_deuda is null or clientes_deuda between 0 and 100000),
  recibido timestamptz not null default now(),
  primary key (user_id, producto, dia)
);
create index if not exists resumen_diario_dia_idx on resumen_diario (producto, dia);
alter table resumen_diario enable row level security;
revoke all on resumen_diario from anon, authenticated;

-- Conteo de USO por función (solo cuántas veces, por día): "cobrar 12, fiado 3". Nunca contenido, nombres ni montos.
-- Solo se guarda con el permiso de compartir datos en su versión nueva (>= 1.5) y se borra si el usuario lo retira.
create table if not exists uso_diario (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  dia date not null,
  funcion text not null check (funcion ~ '^[a-z_]{1,24}$'),
  n int not null check (n between 1 and 100000),
  recibido timestamptz not null default now(),
  primary key (user_id, producto, dia, funcion)
);
create index if not exists uso_diario_dia_idx on uso_diario (producto, dia);
alter table uso_diario enable row level security;
revoke all on uso_diario from anon, authenticated;

-- ---------------------------------------------------------------- funciones que sí usa la app
create or replace function mi_consentimiento(p_producto text)
returns json language plpgsql security definer set search_path = public as $$
declare r consentimientos%rowtype;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  select * into r from consentimientos where user_id = auth.uid() and producto = p_producto;
  return json_build_object('compartir_datos', coalesce(r.compartir_datos, false), 'ofertas', coalesce(r.ofertas, false),
    'decidido', r.user_id is not null, 'version', coalesce(r.version, ''));
end $$;

create or replace function fijar_consentimiento(p_producto text, p_compartir boolean, p_ofertas boolean, p_version text)
returns json language plpgsql security definer set search_path = public as $$
declare comp boolean := coalesce(p_compartir, false); ofe boolean := coalesce(p_ofertas, false) and coalesce(p_compartir, false);
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  insert into consentimientos (user_id, producto, compartir_datos, ofertas, version, actualizado)
  values (auth.uid(), p_producto, comp, ofe, left(coalesce(p_version, ''), 10), now())
  on conflict (user_id, producto) do update
    set compartir_datos = excluded.compartir_datos, ofertas = excluded.ofertas, version = excluded.version, actualizado = now();
  if not comp then
    -- retirar el permiso borra lo ya enviado
    delete from resumen_diario where user_id = auth.uid() and producto = p_producto;
    delete from uso_diario where user_id = auth.uid() and producto = p_producto;
  end if;
  return json_build_object('compartir_datos', comp, 'ofertas', ofe, 'decidido', true);
end $$;

create or replace function enviar_resumenes(p_producto text, p_filas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare f jsonb; n int := 0; d date;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  if not exists (select 1 from consentimientos where user_id = auth.uid() and producto = p_producto and compartir_datos) then
    raise exception 'sin consentimiento' using errcode = 'P0001';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 60 then
    raise exception 'datos inválidos' using errcode = '22023';
  end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    d := (f->>'dia')::date;
    if d < current_date - 400 or d > current_date + 1 then continue; end if;
    insert into resumen_diario (user_id, producto, dia, ventas_n, ventas_usd, fiado_nuevo_usd, abonos_n, abonos_usd, fiado_pendiente_usd, clientes_deuda, recibido)
    values (auth.uid(), p_producto, d,
      greatest(0, coalesce((f->>'ventas_n')::int, 0)), greatest(0, coalesce((f->>'ventas_usd')::numeric, 0)),
      greatest(0, coalesce((f->>'fiado_nuevo_usd')::numeric, 0)), greatest(0, coalesce((f->>'abonos_n')::int, 0)),
      greatest(0, coalesce((f->>'abonos_usd')::numeric, 0)),
      case when f->>'fiado_pendiente_usd' is null then null else greatest(0, (f->>'fiado_pendiente_usd')::numeric) end,
      case when f->>'clientes_deuda' is null then null else greatest(0, (f->>'clientes_deuda')::int) end, now())
    on conflict (user_id, producto, dia) do update set
      ventas_n = excluded.ventas_n, ventas_usd = excluded.ventas_usd, fiado_nuevo_usd = excluded.fiado_nuevo_usd,
      abonos_n = excluded.abonos_n, abonos_usd = excluded.abonos_usd,
      fiado_pendiente_usd = excluded.fiado_pendiente_usd, clientes_deuda = excluded.clientes_deuda, recibido = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- Recibe: [{"dia":"2026-12-08","f":{"venta":3,"v_cobrar":10}}]. Solo con permiso de la versión >= 1.5. Nombres de función: a-z y _ (máx. 24).
create or replace function enviar_uso(p_producto text, p_filas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare f jsonb; k text; v numeric; n int := 0; d date; ver text; nf int;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  select version into ver from consentimientos where user_id = auth.uid() and producto = p_producto and compartir_datos;
  if ver is null or ver !~ '^[0-9]+\.[0-9]+$' or string_to_array(ver, '.')::int[] < array[1, 5] then
    raise exception 'sin consentimiento' using errcode = 'P0001';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 30 then
    raise exception 'datos inválidos' using errcode = '22023';
  end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    begin d := (f->>'dia')::date; exception when others then continue; end;
    if d is null or d < current_date - 60 or d > current_date + 1 then continue; end if;
    if jsonb_typeof(f->'f') <> 'object' then continue; end if;
    nf := 0;
    for k, v in select key, case when jsonb_typeof(value) = 'number' then value::text::numeric else null end from jsonb_each(f->'f') loop
      exit when nf >= 40;
      if k !~ '^[a-z_]{1,24}$' or v is null or v < 1 then continue; end if;
      insert into uso_diario (user_id, producto, dia, funcion, n, recibido)
      values (auth.uid(), p_producto, d, k, least(v, 100000)::int, now())
      on conflict (user_id, producto, dia, funcion) do update set n = greatest(uso_diario.n, excluded.n), recibido = now();
      nf := nf + 1; n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

revoke all on function mi_consentimiento(text) from public, anon, authenticated;
revoke all on function enviar_uso(text, jsonb) from public, anon, authenticated;
revoke all on function fijar_consentimiento(text, boolean, boolean, text) from public, anon, authenticated;
revoke all on function enviar_resumenes(text, jsonb) from public, anon, authenticated;
grant execute on function mi_consentimiento(text) to authenticated;
grant execute on function fijar_consentimiento(text, boolean, boolean, text) to authenticated;
grant execute on function enviar_resumenes(text, jsonb) to authenticated;
grant execute on function enviar_uso(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- 3. aliados y referidos (solo administrador)
create table if not exists aliados (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(nombre) between 2 and 80),
  tipo text not null default 'otro' check (tipo in ('banco', 'prestamista', 'seguros', 'psp', 'otro')),
  contacto text not null default '' check (char_length(contacto) <= 200),
  activo boolean not null default true,
  nota text not null default '' check (char_length(nota) <= 300),
  creado timestamptz not null default now()
);
create table if not exists referidos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  aliado_id uuid not null references aliados(id) on delete restrict,
  estado text not null default 'enviado' check (estado in ('enviado', 'contactado', 'aprobado', 'rechazado', 'pagado')),
  comision_usd numeric(10,2) not null default 0 check (comision_usd >= 0),
  nota text not null default '' check (char_length(nota) <= 300),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table aliados enable row level security;
alter table referidos enable row level security;
revoke all on aliados from anon, authenticated;
revoke all on referidos from anon, authenticated;

-- Un referido solo se puede crear si el usuario autorizó ofertas (segunda casilla), y solo con datos compartidos.
create or replace function referidos_exigen_permiso()
returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from consentimientos c where c.user_id = new.user_id and c.producto = new.producto and c.compartir_datos and c.ofertas) then
    raise exception 'el usuario no autorizó recibir ofertas de aliados' using errcode = 'P0001';
  end if;
  new.actualizado := now();
  return new;
end $$;
drop trigger if exists referidos_permiso on referidos;
create trigger referidos_permiso before insert on referidos for each row execute function referidos_exigen_permiso();

-- ---------------------------------------------------------------- 4. perfil de confianza (indicativo, solo con permiso)
-- Puntaje 0-100 de los últimos 90 días: constancia 40 + volumen 20 + recuperación de fiados 30 + antigüedad 10.
-- NO es un puntaje crediticio ni una decisión: es una señal para orientar a qué aliado conviene presentarlo.
create or replace view perfil_confianza as
with base as (
  select r.user_id, r.producto,
    count(*) filter (where r.ventas_n > 0 and r.dia >= current_date - 90) as dias_activos_90,
    coalesce(sum(r.ventas_usd) filter (where r.dia >= current_date - 90), 0) as ventas_usd_90,
    coalesce(sum(r.fiado_nuevo_usd) filter (where r.dia >= current_date - 90), 0) as fiado_nuevo_90,
    coalesce(sum(r.abonos_usd) filter (where r.dia >= current_date - 90), 0) as abonos_90,
    min(r.dia) as primer_dia
  from resumen_diario r
  join consentimientos c on c.user_id = r.user_id and c.producto = r.producto and c.compartir_datos
  group by r.user_id, r.producto
), calc as (
  select b.*,
    case when b.fiado_nuevo_90 > 0 then least(1, b.abonos_90 / b.fiado_nuevo_90) else null end as ratio_recuperacion,
    40 * least(1, b.dias_activos_90 / 60.0) as p_constancia,
    20 * least(1, b.ventas_usd_90 / 1500.0) as p_volumen,
    10 * least(1, (current_date - b.primer_dia) / 90.0) as p_antiguedad
  from base b
)
select c.user_id, c.producto, p.email, p.nombre, p.apellido, p.telefono,
  round(c.p_constancia + c.p_volumen + c.p_antiguedad + 30 * coalesce(c.ratio_recuperacion, 0.8))::int as puntaje,
  case when round(c.p_constancia + c.p_volumen + c.p_antiguedad + 30 * coalesce(c.ratio_recuperacion, 0.8)) >= 75 then 'A'
       when round(c.p_constancia + c.p_volumen + c.p_antiguedad + 30 * coalesce(c.ratio_recuperacion, 0.8)) >= 55 then 'B'
       when round(c.p_constancia + c.p_volumen + c.p_antiguedad + 30 * coalesce(c.ratio_recuperacion, 0.8)) >= 35 then 'C'
       else 'D' end as nivel,
  c.dias_activos_90, round(c.ventas_usd_90, 2) as ventas_usd_90, round(c.ratio_recuperacion::numeric, 2) as ratio_recuperacion,
  (current_date - c.primer_dia) as dias_con_datos, k.ofertas as autoriza_ofertas
from calc c
join consentimientos k on k.user_id = c.user_id and k.producto = c.producto
left join perfiles p on p.id = c.user_id;
revoke all on perfil_confianza from anon, authenticated;

-- ---------------------------------------------------------------- 5. panel de métricas (solo administrador)
create or replace view panel_negocios as
select l.user_id, l.producto, p.email, p.nombre, p.apellido, p.telefono, l.prueba_inicio::date as inicio_prueba,
  l.plan_hasta,
  case when l.plan_hasta >= current_date then 'plan'
       when l.prueba_inicio + interval '30 days' > now() then 'prueba'
       else 'vencida' end as estado,
  coalesce(k.compartir_datos, false) as comparte_datos, coalesce(k.ofertas, false) as autoriza_ofertas,
  (select max(r.dia) from resumen_diario r where r.user_id = l.user_id and r.producto = l.producto) as ultimo_dia,
  (select count(*) from resumen_diario r where r.user_id = l.user_id and r.producto = l.producto and r.dia >= current_date - 30 and r.ventas_n > 0) as dias_activos_30,
  (select coalesce(sum(r.ventas_usd), 0) from resumen_diario r where r.user_id = l.user_id and r.producto = l.producto and r.dia >= current_date - 30) as ventas_usd_30
from licencias_app l
left join perfiles p on p.id = l.user_id
left join consentimientos k on k.user_id = l.user_id and k.producto = l.producto;
revoke all on panel_negocios from anon, authenticated;

create or replace view panel_resumen as
select producto,
  count(*) as negocios,
  count(*) filter (where estado = 'prueba') as en_prueba,
  count(*) filter (where estado = 'plan') as con_plan,
  count(*) filter (where estado = 'vencida') as vencidos,
  count(*) filter (where comparte_datos) as comparten_datos,
  count(*) filter (where autoriza_ofertas) as autorizan_ofertas,
  count(*) filter (where ultimo_dia >= current_date - 7) as activos_7d,
  coalesce(sum(ventas_usd_30), 0) as ventas_usd_30
from panel_negocios
group by producto;
revoke all on panel_resumen from anon, authenticated;

-- ---------------------------------------------------------------- guía rápida para el administrador (SQL Editor)
--   select * from panel_resumen;                                   -- cómo va cada producto
--   select * from panel_negocios order by ventas_usd_30 desc;      -- negocio por negocio
--   select * from perfil_confianza order by puntaje desc;          -- solo quienes dieron permiso
--   insert into aliados (nombre, tipo, contacto) values ('Banco X', 'banco', 'ejecutivo@banco.com');
--   insert into referidos (user_id, producto, aliado_id) values ('<id>', 'cobraya', '<id aliado>');  -- falla si no autorizó ofertas
