// Disposable PGlite only. No network, keys or real client records.
// Load the existing memory migration unchanged. Minimal stand-ins for earlier
// unrelated migrations cover only the auth, role, module and widget dependencies.
import { readFile } from "node:fs/promises";

export const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const U = "11111111-1111-4111-8111-111111111111", V = "22222222-2222-4222-8222-222222222222";
export const E = "33333333-3333-4333-8333-333333333333", F = "44444444-4444-4444-8444-444444444444";
export const migration = folder => readFile(new URL(`../${folder}/20261226120000_eve_session_scope.sql`,import.meta.url),"utf8");
export const setActor = (db,uid) => db.query("select set_config('test.uid',$1,false)",[uid || ""]);
export async function callRelay(db,user,scope,key=null,claim=false) {
  return db.transaction(async tx => {
    await tx.exec("set local role service_role");
    const r = await tx.query("select public.eve_check_scope($1,$2,$3,$4) as result",[user,scope,key,claim]);
    return r.rows[0].result;
  });
}

export async function setup(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid',true),'')::uuid
    $$;
    create type public.app_role as enum ('admin','fmm','client');
    create table public.user_roles(user_id uuid, role public.app_role);
    create table public.profiles(id uuid primary key, role public.app_role, associated_client_ids uuid[]);
    create table public.clients(id uuid primary key, name text not null, status text, access_locked boolean default false);
    create table public.fulfillment_agents(user_id uuid primary key, agent_key text unique, status text, revoked_at timestamptz, role text);
    create table public.fulfillment_agent_clients(agent_user_id uuid,client_id uuid,primary key(agent_user_id,client_id));
    create table public.client_fulfillment_modules(client_id uuid,module_key text,state text,effective_from date,effective_to date);
    create table public.fulfillment_modules(key text primary key,is_available boolean);
    create table public.chat_conversations(id uuid primary key, client_id uuid, user_id uuid, title text);
    create table public.chat_messages(id uuid primary key,conversation_id uuid);
    create function public.has_role(_user_id uuid,_role public.app_role) returns boolean
      language sql stable as $$ select exists(select from public.user_roles where user_id=_user_id and role=_role) $$;
    create function public.has_client_access(_user_id uuid,_client_id uuid) returns boolean
      language sql stable as $$
        select exists(select from public.profiles where id=_user_id and (role='admin' or _client_id=any(associated_client_ids)))
      $$;
    create function public.can_access_fulfillment(_user_id uuid,_client_id uuid) returns boolean
      language sql stable as $$
        select public.has_role(_user_id,'admin') or exists(
          select from public.fulfillment_agents a join public.fulfillment_agent_clients ac on a.user_id=ac.agent_user_id
          where a.user_id=_user_id and a.status='active' and ac.client_id=_client_id)
      $$;
    create function public.has_fulfillment_module(_client_id uuid,_module_key text) returns boolean
      language sql stable as $$
        select (current_setting('role')='service_role' or public.can_access_fulfillment(auth.uid(),_client_id))
          and exists(select from public.client_fulfillment_modules m join public.fulfillment_modules f on m.module_key=f.key
                     where m.client_id=_client_id and m.module_key=_module_key and m.state='active' and f.is_available
                      and (m.effective_from is null or m.effective_from<=current_date)
                      and (m.effective_to is null or m.effective_to>=current_date))
      $$;
    create function public.fulfillment_caller_kind() returns text language sql stable as $$
      select case when public.has_role(auth.uid(),'admin') then 'admin' when public.has_role(auth.uid(),'fmm') then 'fmm'
        when exists(select from public.fulfillment_agents where user_id=auth.uid() and status='active') then 'agent' end
    $$;
    create function public.ff_fail(text,text) returns void language plpgsql as $$
      begin raise exception 'FF|%|%', $1,$2; end $$;
    create function public.ff_require_person(text) returns void language plpgsql as $$
      begin if public.fulfillment_caller_kind() is distinct from 'admin' then perform public.ff_fail('FORBIDDEN','human required'); end if; end $$;
    create function public.fulfillment_audit() returns trigger language plpgsql as $$ begin return new; end $$;
    create function public.update_updated_at_column() returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;

    insert into auth.users values ('${U}'),('${V}'),('${E}'),('${F}');
    insert into user_roles values ('${U}','admin'),('${V}','admin'),('${F}','fmm');
    insert into profiles values ('${U}','admin','{}'),('${V}','admin','{}'),('${F}','fmm','{${A}}');
    insert into clients(id,name,status) values ('${A}','Cedar North','active'),('${B}','Cedar Snowfighters','active');
    insert into fulfillment_agents values ('${E}','spearlance-agent','active',null,'maker');
    insert into fulfillment_agent_clients values ('${E}','${A}'),('${E}','${B}');
    insert into fulfillment_modules values ('seo',true),('aeo',true),('website',true),('ads',false);
    insert into client_fulfillment_modules select c.id,m.key,'active',null,null from clients c cross join fulfillment_modules m;
    insert into chat_conversations values ('${A}','${A}','${U}','One'),('${B}','${B}','${U}','Two');
    insert into chat_messages values ('${U}','${A}');
  `);
  await db.exec(await readFile(new URL("../migrations/20261214110000_fulfillment_agent_memory.sql",import.meta.url),"utf8"));
}
