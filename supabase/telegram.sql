-- ================================================================ RESUMEN DIARIO POR TELEGRAM
-- Requiere: panel.sql ya ejecutado. Es seguro correrlo más de una vez.
-- ANTES de correrlo (una sola vez, 2 minutos):
--   1. En Telegram abre @BotFather → /newbot → ponle nombre (ej. "CobraYa Panel") → copia el TOKEN que te da.
--   2. Abre tu bot nuevo y escríbele cualquier cosa (ej. "hola"). Sin este paso el bot no puede escribirte.
--   3. Para saber tu CHAT ID: escríbele a @userinfobot y copia el número que dice "Id".
--   4. En Supabase: Database → Extensions → busca "pg_cron" y "pg_net" y actívalos (o deja que este script lo intente).
-- Luego reemplaza TU_TOKEN y TU_CHAT_ID más abajo y ejecuta TODO el script.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Ajustes privados (cerrados a la app): el token queda solo dentro de tu base de datos.
create table if not exists ajustes_panel (
  clave text primary key,
  valor text not null
);
alter table ajustes_panel enable row level security;
revoke all on ajustes_panel from anon, authenticated;

insert into ajustes_panel (clave, valor) values ('telegram_token', 'TU_TOKEN'), ('telegram_chat', 'TU_CHAT_ID')
on conflict (clave) do update set valor = excluded.valor;

create or replace function enviar_telegram(p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare tk text; ch text;
begin
  select valor into tk from ajustes_panel where clave = 'telegram_token';
  select valor into ch from ajustes_panel where clave = 'telegram_chat';
  if tk is null or ch is null or tk = 'TU_TOKEN' or ch = 'TU_CHAT_ID' then
    raise exception 'Falta configurar el token y el chat de Telegram en ajustes_panel';
  end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || tk || '/sendMessage',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('chat_id', ch, 'text', left(coalesce(p_texto, ''), 3900))
  );
end $$;
revoke all on function enviar_telegram(text) from public, anon, authenticated;

create or replace function enviar_resumen_diario()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform enviar_telegram(resumen_texto());
end $$;
revoke all on function enviar_resumen_diario() from public, anon, authenticated;

-- Todos los días a las 8:00 p. m. hora de Colombia (01:00 UTC). Si ya existía, se reemplaza.
select cron.unschedule(jobid) from cron.job where jobname = 'resumen-diario-cobraya';
select cron.schedule('resumen-diario-cobraya', '0 1 * * *', $cron$select enviar_resumen_diario()$cron$);

-- ---------------------------------------------------------------- para probar ahora mismo
--   select enviar_resumen_diario();                                          -- te debe llegar un mensaje a Telegram en segundos
--   select status_code, content from net._http_response order by created desc limit 3;   -- si no llega: aquí sale el motivo
--   select jobname, schedule, active from cron.job;                          -- confirma que quedó programado
-- Para cambiar la hora: cron usa UTC. 8 p. m. Colombia = '0 1 * * *'. 7 a. m. Colombia = '0 12 * * *'.
-- Para apagarlo:  select cron.unschedule('resumen-diario-cobraya');
