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
