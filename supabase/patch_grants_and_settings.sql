-- Execute este patch no Supabase SQL Editor (New query -> Run)
-- 1. Garante permissões para usuários autenticados (mantendo anon bloqueado) + tabela de configurações compartilhadas (TMDB)

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

create table if not exists public.app_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
grant select, insert, update, delete on public.app_settings to authenticated;

drop policy if exists "app_settings_auth_read" on public.app_settings;
create policy "app_settings_auth_read" on public.app_settings
  for select using (auth.role() = 'authenticated');

drop policy if exists "app_settings_admin_write" on public.app_settings;
create policy "app_settings_admin_write" on public.app_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- Permite que qualquer usuário autenticado envie notificação para o Admin (sugestões / novos repos)
drop policy if exists "notifications_insert_any_auth" on public.notifications;
create policy "notifications_insert_any_auth" on public.notifications
  for insert with check (auth.role() = 'authenticated');

-- Tabela auxiliar para guardar dica de senha visível apenas para o Admin
alter table public.accounts add column if not exists display_name text default '';
alter table public.accounts add column if not exists password_hint text default '';
