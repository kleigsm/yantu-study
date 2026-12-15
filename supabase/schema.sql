-- 研途 · 云同步（下一阶段使用；当前前端版本尚未接入）
-- 在 Supabase 项目的 SQL Editor 中执行本文件。
-- 设计：每个用户一行，保存整个学习状态 JSON；由 Row Level Security 保证只能访问自己的数据。

create table if not exists public.study_states (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.study_states enable row level security;

-- 清理旧策略，便于重复执行
drop policy if exists "study_states_select_own" on public.study_states;
drop policy if exists "study_states_insert_own" on public.study_states;
drop policy if exists "study_states_update_own" on public.study_states;
drop policy if exists "study_states_delete_own" on public.study_states;

create policy "study_states_select_own"
  on public.study_states for select
  using (auth.uid() = user_id);

create policy "study_states_insert_own"
  on public.study_states for insert
  with check (auth.uid() = user_id);

create policy "study_states_update_own"
  on public.study_states for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "study_states_delete_own"
  on public.study_states for delete
  using (auth.uid() = user_id);

-- 更新时自动刷新 updated_at
create or replace function public.touch_study_state_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists study_states_touch_updated_at on public.study_states;
create trigger study_states_touch_updated_at
  before update on public.study_states
  for each row execute function public.touch_study_state_updated_at();
