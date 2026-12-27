create or replace function public.resolve_login_email(login_input text)
returns text
language sql
security definer
stable
as $$
  select a.user_id || '@plasma.local'
  from public.accounts a
  where a.active = true
    and (
      a.user_id = trim(login_input)
      or lower(coalesce(a.display_name, '')) = lower(trim(login_input))
      or exists (
        select 1 from public.profiles p
        where p.account_id = a.id
          and p.is_master = true
          and lower(p.name) = lower(trim(login_input))
      )
    )
  order by (a.user_id = trim(login_input)) desc, a.created_at asc
  limit 1;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;
