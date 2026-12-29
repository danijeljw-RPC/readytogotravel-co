-- The corporate site's part of the rtgt-prod database. Safe to run again.
-- Production objects belong to the shared "postgres" role.
set role postgres;

begin;

create schema if not exists corporate;

create table if not exists corporate.launch_signups (
  id bigint generated always as identity primary key,
  email text not null unique check (email = lower(email) and length(email) <= 254),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The website signs in as this role, which can add a signup and nothing else.
-- It cannot sign in until it is given a password. See README.md.
do $$
begin
  if not exists (select from pg_roles where rolname = 'corporate_site') then
    create role corporate_site login;
  end if;
end
$$;

grant usage on schema corporate to corporate_site;
-- ON CONFLICT (email) needs to read the email column.
grant insert (email), select (email), update (updated_at) on corporate.launch_signups to corporate_site;

commit;
