
-- ---------------------------------------------------------------- licencias: prueba gratis de 7 días + plan de pago
-- Una fila por usuario y producto. La prueba empieza la PRIMERA vez que el usuario abre el producto (hora del servidor).
-- Nadie puede leer ni escribir esta tabla desde la app: solo la función mi_licencia(). El plan se activa a mano (ver abajo).
create table if not exists licencias (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  prueba_inicio timestamptz not null default now(),
  plan_hasta date,
  nota text not null default '' check (char_length(nota) <= 200),
  primary key (user_id, producto)
);
alter table licencias enable row level security;
revoke all on licencias from anon, authenticated;

create or replace function mi_licencia(p_producto text)
returns json
language plpgsql security definer set search_path = public as $$
declare
  r licencias%rowtype;
begin
  if auth.uid() is null then
    raise exception 'no autenticado' using errcode = '28000';
  end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then
    raise exception 'producto inválido' using errcode = '22023';
  end if;
  insert into licencias (user_id, producto) values (auth.uid(), p_producto) on conflict do nothing;
  select * into r from licencias where user_id = auth.uid() and producto = p_producto;
  return json_build_object('prueba_inicio', r.prueba_inicio, 'plan_hasta', r.plan_hasta, 'ahora', now());
end $$;
revoke all on function mi_licencia(text) from public, anon, authenticated;
grant execute on function mi_licencia(text) to authenticated;

-- Para ACTIVAR un plan (después de recibir el pago), en SQL Editor:
--   insert into licencias (user_id, producto, plan_hasta)
--   select id, 'cobraya', current_date + 30 from auth.users where email = 'cliente@correo.com'
--   on conflict (user_id, producto) do update set plan_hasta = greatest(coalesce(licencias.plan_hasta, current_date), current_date) + 30;
