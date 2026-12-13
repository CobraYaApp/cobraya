-- ================================================================ PANEL DEL DUEÑO (solo administradores)
-- Requiere: schema.sql, capas.sql y licencias.sql (en ese orden). Es seguro correrlo más de una vez.
-- Qué hace: junta en un solo resultado cuántas cuentas hay, cuántas están activas (hoy / 7 / 30 días), si vuelven, ventas,
-- funciones más usadas, quién necesita atención y quién vence pronto. La página /panel de la app lo muestra; Telegram lo resume.
-- Nada de esto lo puede leer una cuenta normal: solo quien esté en la tabla "admins".

create table if not exists admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table admins enable row level security;
revoke all on admins from anon, authenticated;

-- Para dar acceso al panel (cambia el correo por el tuyo; la cuenta debe estar ya registrada en la app):
insert into admins (user_id) select id from auth.users where email = 'cobrayaapp@gmail.com' on conflict do nothing;

-- ---------------------------------------------------------------- cuentas por producto (vista cerrada)
create or replace view panel_cuentas as
select pr.producto, au.id as user_id, au.email::text as email, au.created_at as creada, au.last_sign_in_at as ultimo_ingreso,
  coalesce(pf.nombre, '') as nombre, coalesce(pf.apellido, '') as apellido, coalesce(pf.telefono, '') as telefono,
  l.prueba_inicio, l.plan_hasta, l.limite_equipos, (l.user_id is not null) as abrio_app
from auth.users au
join lateral (select unnest(array['cobraya', 'bitacorapro']) as producto) pr on true
left join perfiles pf on pf.id = au.id
left join licencias_app l on l.user_id = au.id and l.producto = pr.producto
where l.user_id is not null or pf.producto_origen = pr.producto;
revoke all on panel_cuentas from anon, authenticated;

create or replace function etiqueta_funcion(p text)
returns text language sql immutable as $$
  select coalesce(case p
    when 'abrir' then 'Abrir la app' when 'v_cobrar' then 'Pantalla Cobrar' when 'v_caja' then 'Pantalla Caja'
    when 'v_fiados' then 'Pantalla Fiados' when 'v_negocio' then 'Pantalla Mi Negocio'
    when 'venta' then 'Venta cobrada' when 'venta_fiada' then 'Venta fiada' when 'anulacion' then 'Venta anulada'
    when 'abono' then 'Abono de fiado' when 'recordatorio' then 'Recordatorio de pago' when 'cierre_caja' then 'Cierre de caja'
    when 'whatsapp' then 'Mensaje por WhatsApp' when 'pedir_pago' then 'Pedir pago por WhatsApp' when 'cajero' then 'Cambio de cajero'
    when 'stock' then 'Aviso de stock' when 'promesa' then 'Promesa de pago' when 'respaldo_nube' then 'Respaldo en la nube'
    when 'guia' then 'Guía de uso' when 'tasa' then 'Tasa del día'
    when 'vuelto_billete' then 'Botón: paga con billete (vuelto)' when 'vuelto_pm' then 'Vuelto por Pago Móvil'
    when 'vuelto_credito' then 'Vuelto como saldo a favor' when 'usa_credito' then 'Uso de saldo a favor'
    when 'precio_dual' then 'Venta con precio dual (divisa)' when 'comprobante' then 'Comprobante de venta' end, p)
$$;

-- ---------------------------------------------------------------- todos los números (uso interno: no se expone a la app)
create or replace function panel_datos(p_producto text)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_hoy date := (now() at time zone 'America/Caracas')::date;
  v_dp int := case when p_producto = 'bitacorapro' then 7 else 30 end;
  r json;
begin
  with c as (
    select pc.*,
      case when pc.plan_hasta >= v_hoy then 'plan'
           when pc.prueba_inicio is null then 'sin_abrir'
           when pc.prueba_inicio + make_interval(days => v_dp) > now() then 'prueba'
           else 'vencida' end as estado,
      (pc.creada at time zone 'America/Caracas')::date as dia_creada,
      coalesce(k.compartir_datos, false) as comparte
    from panel_cuentas pc
    left join consentimientos k on k.user_id = pc.user_id and k.producto = pc.producto
    where pc.producto = p_producto
  ), ap as (
    select a.user_id, a.dia from aperturas a where a.producto = p_producto
  ), por_usuario as (
    select user_id, count(distinct dia) as dias, max(dia) as ultimo,
      count(distinct dia) filter (where dia > v_hoy - 30) as dias30
    from ap group by user_id
  ), rd as (
    select * from resumen_diario where producto = p_producto
  ), uso as (
    select funcion,
      coalesce(sum(n) filter (where dia = v_hoy), 0) as hoy,
      coalesce(sum(n) filter (where dia > v_hoy - 7), 0) as d7,
      coalesce(sum(n) filter (where dia > v_hoy - 30), 0) as d30,
      count(distinct user_id) filter (where dia > v_hoy - 7) as negocios_7d,
      count(distinct user_id) filter (where dia > v_hoy - 30) as negocios_30d
    from uso_diario where producto = p_producto and dia > v_hoy - 30
    group by funcion
  )
  select json_build_object(
    'producto', p_producto,
    'generado', now(),
    'hoy', v_hoy,
    'dias_prueba', v_dp,
    'cuentas', json_build_object(
      'registradas', (select count(*) from c),
      'abrieron_app', (select count(*) from c where abrio_app),
      'nuevas_hoy', (select count(*) from c where dia_creada = v_hoy),
      'nuevas_7d', (select count(*) from c where dia_creada > v_hoy - 7),
      'nuevas_30d', (select count(*) from c where dia_creada > v_hoy - 30)),
    'activos', json_build_object(
      'hoy', (select count(distinct user_id) from ap where dia = v_hoy),
      'd7', (select count(distinct user_id) from ap where dia > v_hoy - 7),
      'd30', (select count(distinct user_id) from ap where dia > v_hoy - 30),
      'semana_anterior', (select count(distinct user_id) from ap where dia > v_hoy - 14 and dia <= v_hoy - 7),
      'volvieron', (select count(*) from por_usuario where dias >= 2),
      'abrieron', (select count(*) from por_usuario)),
    'estado', json_build_object(
      'prueba', (select count(*) from c where estado = 'prueba'),
      'plan', (select count(*) from c where estado = 'plan'),
      'vencida', (select count(*) from c where estado = 'vencida'),
      'sin_abrir', (select count(*) from c where estado = 'sin_abrir'),
      'comparten_datos', (select count(*) from c where comparte)),
    'ventas', json_build_object(
      'usd_hoy', (select coalesce(sum(ventas_usd) filter (where dia = v_hoy), 0) from rd),
      'n_hoy', (select coalesce(sum(ventas_n) filter (where dia = v_hoy), 0) from rd),
      'usd_7d', (select coalesce(sum(ventas_usd) filter (where dia > v_hoy - 7), 0) from rd),
      'n_7d', (select coalesce(sum(ventas_n) filter (where dia > v_hoy - 7), 0) from rd),
      'usd_30d', (select coalesce(sum(ventas_usd) filter (where dia > v_hoy - 30), 0) from rd),
      'n_30d', (select coalesce(sum(ventas_n) filter (where dia > v_hoy - 30), 0) from rd),
      'abonos_usd_30d', (select coalesce(sum(abonos_usd) filter (where dia > v_hoy - 30), 0) from rd)),
    'serie', (select coalesce(json_agg(json_build_object(
        'dia', g.d,
        'nuevas', (select count(*) from c where dia_creada = g.d),
        'activos', (select count(distinct user_id) from ap where dia = g.d),
        'ventas_usd', (select coalesce(sum(ventas_usd), 0) from rd where dia = g.d),
        'ventas_n', (select coalesce(sum(ventas_n), 0) from rd where dia = g.d)
      ) order by g.d), '[]'::json)
      from generate_series(0, 29) as gs(i), lateral (select v_hoy - 29 + gs.i as d) g),
    'uso', (select coalesce(json_agg(json_build_object(
        'funcion', funcion, 'etiqueta', etiqueta_funcion(funcion), 'hoy', hoy, 'd7', d7, 'd30', d30,
        'negocios_7d', negocios_7d, 'negocios_30d', negocios_30d) order by d7 desc, d30 desc, funcion), '[]'::json) from uso),
    'alertas', json_build_object(
      'sin_entrar', (select coalesce(json_agg(json_build_object('email', email, 'nombre', trim(nombre || ' ' || apellido), 'telefono', telefono, 'creada', creada) order by creada desc), '[]'::json)
        from c where ultimo_ingreso is null and creada < now() - interval '10 minutes'),
      'no_volvieron', (select coalesce(json_agg(json_build_object('email', c.email, 'nombre', trim(c.nombre || ' ' || c.apellido), 'telefono', c.telefono, 'creada', c.creada) order by c.creada desc), '[]'::json)
        from c join por_usuario pu on pu.user_id = c.user_id where pu.dias = 1 and c.creada < now() - interval '2 days'),
      'por_vencer', (select coalesce(json_agg(json_build_object('email', email, 'nombre', trim(nombre || ' ' || apellido), 'telefono', telefono,
          'dias', greatest(0, ceil(extract(epoch from (prueba_inicio + make_interval(days => v_dp) - now())) / 86400)::int)) order by prueba_inicio), '[]'::json)
        from c where estado = 'prueba' and prueba_inicio + make_interval(days => v_dp) <= now() + interval '5 days')),
    'usuarios', (select coalesce(json_agg(json_build_object(
        'email', c.email, 'nombre', trim(c.nombre || ' ' || c.apellido), 'telefono', c.telefono, 'creada', c.dia_creada, 'estado', c.estado,
        'ultimo_dia', pu.ultimo, 'dias_activos_30', coalesce(pu.dias30, 0), 'comparte', c.comparte, 'limite_equipos', c.limite_equipos,
        'ventas_usd_30', (select coalesce(sum(ventas_usd) filter (where dia > v_hoy - 30), 0) from rd where rd.user_id = c.user_id)
      ) order by pu.ultimo desc nulls last, c.creada desc), '[]'::json)
      from (select * from c order by creada desc limit 200) c left join por_usuario pu on pu.user_id = c.user_id)
  ) into r;
  return r;
end $$;
revoke all on function panel_datos(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- lo que llama la página /panel (solo administradores)
create or replace function panel_admin(p_producto text default 'cobraya')
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from admins where user_id = auth.uid()) then
    raise exception 'no autorizado' using errcode = '42501';
  end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then
    raise exception 'producto inválido' using errcode = '22023';
  end if;
  return panel_datos(p_producto);
end $$;
revoke all on function panel_admin(text) from public, anon, authenticated;
grant execute on function panel_admin(text) to authenticated;

-- ---------------------------------------------------------------- texto corto para Telegram (uso interno)
create or replace function resumen_texto()
returns text language plpgsql stable security definer set search_path = public as $$
declare
  d json := panel_datos('cobraya');
  b json := panel_datos('bitacorapro');
  t text;
  l text;
begin
  t := E'📊 CobraYa · ' || to_char((d->>'hoy')::date, 'DD/MM/YYYY') || E'\n'
    || '👥 Cuentas: ' || (d#>>'{cuentas,registradas}') || ' (+' || (d#>>'{cuentas,nuevas_hoy}') || ' hoy, +' || (d#>>'{cuentas,nuevas_7d}') || E' en 7 días)\n'
    || '🟢 Activos: hoy ' || (d#>>'{activos,hoy}') || ' · 7 días ' || (d#>>'{activos,d7}') || ' · 30 días ' || (d#>>'{activos,d30}') || E'\n'
    || '💵 Ventas hoy: US$ ' || to_char((d#>>'{ventas,usd_hoy}')::numeric, 'FM999999990.00') || ' (' || (d#>>'{ventas,n_hoy}') || ') · 7 días: US$ ' || to_char((d#>>'{ventas,usd_7d}')::numeric, 'FM999999990.00') || E'\n'
    || '⏳ Prueba ' || (d#>>'{estado,prueba}') || ' · Plan ' || (d#>>'{estado,plan}') || ' · Vencidas ' || (d#>>'{estado,vencida}');
  select string_agg(coalesce(u->>'etiqueta', u->>'funcion') || ' ' || (u->>'d7'), ' · ') into l
    from (select u from json_array_elements(d->'uso') u order by (u->>'d7')::int desc limit 5) x where (u->>'d7')::int > 0;
  if l is not null then t := t || E'\n🔝 Más usado (7 días): ' || l; end if;
  select string_agg(a->>'email', ', ') into l from json_array_elements(d#>'{alertas,sin_entrar}') a;
  if l is not null then t := t || E'\n⚠️ Se registraron y no han entrado: ' || l; end if;
  select string_agg((a->>'email') || ' (' || (a->>'dias') || ' d)', ', ') into l from json_array_elements(d#>'{alertas,por_vencer}') a;
  if l is not null then t := t || E'\n⏰ Prueba por vencer: ' || l; end if;
  if (b#>>'{cuentas,registradas}')::int > 0 then
    t := t || E'\n\n🔧 BitácoraPro: ' || (b#>>'{cuentas,registradas}') || ' cuentas · activos 7 días ' || (b#>>'{activos,d7}') || ' · en plan ' || (b#>>'{estado,plan}');
  end if;
  return t;
end $$;
revoke all on function resumen_texto() from public, anon, authenticated;

-- ---------------------------------------------------------------- guía rápida
--   select resumen_texto();                     -- ver el texto que llegaría a Telegram
--   insert into admins (user_id) select id from auth.users where email = 'otro@correo.com' on conflict do nothing;  -- otro administrador
