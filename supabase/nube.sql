
-- ---------------------------------------------------------------- copia en la nube (respaldo del propio usuario)
-- Una copia por usuario y producto. Solo la puede leer/escribir/borrar su dueño, y solo mediante estas funciones.
-- Es un servicio aparte de "Mis datos": el usuario lo activa a propósito y puede borrar su copia cuando quiera.
create table if not exists respaldos (
  user_id uuid not null references auth.users(id) on delete cascade,
  producto text not null check (producto in ('cobraya', 'bitacorapro')),
  datos jsonb not null,
  bytes int not null default 0,
  actualizado timestamptz not null default now(),
  primary key (user_id, producto)
);
alter table respaldos enable row level security;
revoke all on respaldos from anon, authenticated;

create or replace function guardar_respaldo(p_producto text, p_datos jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'datos inválidos' using errcode = '22023'; end if;
  n := octet_length(p_datos::text);
  if n > 3000000 then raise exception 'respaldo demasiado grande' using errcode = '54000'; end if;
  insert into respaldos (user_id, producto, datos, bytes, actualizado) values (auth.uid(), p_producto, p_datos, n, now())
  on conflict (user_id, producto) do update set datos = excluded.datos, bytes = excluded.bytes, actualizado = now();
  return json_build_object('actualizado', now(), 'bytes', n);
end $$;

create or replace function obtener_respaldo(p_producto text)
returns json language plpgsql security definer set search_path = public as $$
declare r respaldos%rowtype;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  select * into r from respaldos where user_id = auth.uid() and producto = p_producto;
  if not found then return null; end if;
  return json_build_object('datos', r.datos, 'actualizado', r.actualizado, 'bytes', r.bytes);
end $$;

create or replace function info_respaldo(p_producto text)
returns json language plpgsql security definer set search_path = public as $$
declare r respaldos%rowtype;
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  select * into r from respaldos where user_id = auth.uid() and producto = p_producto;
  if not found then return json_build_object('existe', false); end if;
  return json_build_object('existe', true, 'actualizado', r.actualizado, 'bytes', r.bytes);
end $$;

create or replace function borrar_respaldo(p_producto text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'no autenticado' using errcode = '28000'; end if;
  if p_producto is null or p_producto not in ('cobraya', 'bitacorapro') then raise exception 'producto inválido' using errcode = '22023'; end if;
  delete from respaldos where user_id = auth.uid() and producto = p_producto;
  return true;
end $$;

revoke all on function guardar_respaldo(text, jsonb) from public, anon, authenticated;
revoke all on function obtener_respaldo(text) from public, anon, authenticated;
revoke all on function info_respaldo(text) from public, anon, authenticated;
revoke all on function borrar_respaldo(text) from public, anon, authenticated;
grant execute on function guardar_respaldo(text, jsonb) to authenticated;
grant execute on function obtener_respaldo(text) to authenticated;
grant execute on function info_respaldo(text) to authenticated;
grant execute on function borrar_respaldo(text) to authenticated;
