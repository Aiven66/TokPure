-- ============================================================
-- TokPure 邀请增长环 · 数据表（幂等，可重复执行）
-- 在 Supabase SQL Editor 里整体粘贴执行一次即可。
--
-- 机制：
--   邀请人分享 /?ref=CODE → 被邀请人注册即得 7 天 Pro
--   → 被邀请人首次付费后，邀请人得 30 天 Pro
-- ============================================================

-- 邀请码：一人一码
create table if not exists public.referral_codes (
  user_id    uuid primary key references public.users(id) on delete cascade,
  code       text unique not null,
  created_at timestamptz not null default now()
);

-- 归因关系：一个被邀请人只能被归因一次
create table if not exists public.referrals (
  id            uuid primary key default gen_random_uuid(),
  inviter_id    uuid not null references public.users(id) on delete cascade,
  invitee_id    uuid not null unique references public.users(id) on delete cascade,
  code          text not null,
  status        text not null default 'registered', -- registered | paid
  invitee_email text,
  reward_days   integer not null default 0,
  created_at    timestamptz not null default now(),
  rewarded_at   timestamptz
);

create index if not exists referrals_inviter_idx on public.referrals(inviter_id);
create index if not exists referral_codes_code_idx on public.referral_codes(code);

alter table public.referral_codes enable row level security;
alter table public.referrals     enable row level security;

-- 只允许读自己的邀请码与「我邀请的人」（写入一律走 service role）
drop policy if exists referral_codes_select_self on public.referral_codes;
create policy referral_codes_select_self on public.referral_codes
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists referrals_select_inviter on public.referrals;
create policy referrals_select_inviter on public.referrals
  for select using (auth.uid() = inviter_id or auth.uid() = invitee_id or public.is_admin());
