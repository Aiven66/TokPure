'use strict';

/**
 * 邀请增长环 · 服务端公共逻辑。
 *
 * 规则（必读）：
 *   1. 一人一码，码由 user_id 派生，无需用户起名。
 *   2. 被邀请人首次归因即得 7 天 Pro（直接体验付费能力，降低尝试门槛）。
 *   3. 被邀请人首次付费后，邀请人得 30 天 Pro（收入对齐，防刷）。
 *   4. 一个账号只能被归因一次；不能邀请自己；邀请人最多累计 12 次奖励。
 *
 * 奖励落库方式：写入/续期 subscriptions 行（status=trialing），
 * 与支付 webhook 共用同一行数据，正式购买时会被 PATCH 成 active 月度订阅。
 */

const crypto = require('crypto');
const { rest } = require('./_lib');
const { getSubscription, isEntitled } = require('./_payment');

const INVITEE_DAYS = 7;
const INVITER_DAYS = 30;
const MAX_INVITER_REWARDS = 12;
const DAY_MS = 86400000;

function makeCode(userId) {
  const digest = crypto
    .createHash('sha256')
    .update(String(userId))
    .digest('base64')
    .replace(/[+/=]/g, '')
    .slice(0, 8)
    .toUpperCase();
  return `TP${digest}`;
}

/** 读取（必要时创建）用户邀请码。表不存在时返回 null，调用方据此降级。 */
async function ensureCode(userId) {
  const found = await rest(`referral_codes?select=code&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  if (!found.ok) return null;
  if (Array.isArray(found.data) && found.data[0] && found.data[0].code) return found.data[0].code;

  const code = makeCode(userId);
  const inserted = await rest('referral_codes', {
    method: 'POST',
    headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
    body: JSON.stringify([{ user_id: userId, code }]),
  });
  if (inserted.ok) return code;

  const retry = await rest(`referral_codes?select=code&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  if (retry.ok && Array.isArray(retry.data) && retry.data[0]) return retry.data[0].code;
  return null;
}

async function codeToUserId(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!/^TP[A-Z0-9]{8}$/.test(clean)) return null;
  const { ok, data } = await rest(`referral_codes?select=user_id&code=eq.${encodeURIComponent(clean)}&limit=1`);
  if (!ok || !Array.isArray(data) || !data[0]) return null;
  return data[0].user_id;
}

/**
 * 给用户加 N 天 Pro。
 * - 已在权益期内：从当前到期日往后顺延；
 * - 没有订阅行：新建 trialing 行（只影响 entitlement，不产生订单金额）。
 */
async function grantProDays(userId, days) {
  const add = Math.max(1, Math.min(365, Math.floor(days)));
  const now = Date.now();
  const sub = await getSubscription(userId);
  const iso = new Date(now).toISOString();

  if (sub) {
    const currentEnd = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
    const base = isEntitled(sub) && Number.isFinite(currentEnd) ? Math.max(now, currentEnd) : now;
    const row = {
      plan_type: 'pro',
      plan: sub.plan || 'referral',
      // 已付费用户保持 active，避免把正式订阅降级成试用态
      status: sub.status === 'active' || sub.status === 'canceled' ? sub.status : 'trialing',
      current_period_start: sub.current_period_start || iso,
      current_period_end: new Date(base + add * DAY_MS).toISOString(),
      updated_at: iso,
    };
    const r = await rest(`subscriptions?id=eq.${encodeURIComponent(sub.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    if (!r.ok) console.error('[referral] 续期失败:', r.data);
    return r.ok;
  }

  const insertTrial = () =>
    rest('subscriptions', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify([
        {
          user_id: userId,
          plan_type: 'pro',
          plan: 'referral',
          status: 'trialing',
          amount: 0,
          current_period_start: iso,
          current_period_end: new Date(now + add * DAY_MS).toISOString(),
        },
      ]),
    });

  let r = await insertTrial();
  // 外键失败说明 public.users 还没有这一行（新注册/测试账号），补齐后重试一次
  if (!r.ok && String(r.data && r.data.code) === '23503') {
    const email = await resolveEmail(userId);
    if (email) {
      await ensureUserRow(userId, email);
      r = await insertTrial();
    }
  }
  if (!r.ok) console.error('[referral] 写入试用失败:', r.data);
  return r.ok;
}

/** 订阅表外键指向 public.users：注册瞬间该行可能还没建好，先补齐再发奖 */
async function ensureUserRow(userId, email) {
  if (!userId || !email) return;
  await rest('users?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify([{ id: userId, email: String(email).toLowerCase() }]),
  });
}

/** 从 Supabase Auth 反查邮箱（邀请人发奖时本地没有邮箱） */
async function resolveEmail(userId) {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !key) return null;
  try {
    const res = await fetch(`${base}/auth/v1/admin/users/${userId}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.email ? data.email : null;
  } catch {
    return null;
  }
}

/** 归因：被邀请人注册后调用，成功即发放新人 7 天。 */
async function attribute({ inviteeId, inviteeEmail, code }) {
  const inviterId = await codeToUserId(code);
  if (!inviterId) return { ok: false, reason: 'invalid_code' };
  if (inviterId === inviteeId) return { ok: false, reason: 'self_invite' };

  await ensureUserRow(inviteeId, inviteeEmail);

  const existing = await rest(
    `referrals?select=id&invitee_id=eq.${encodeURIComponent(inviteeId)}&limit=1`,
  );
  if (!existing.ok) return { ok: false, reason: 'not_enabled' };
  if (Array.isArray(existing.data) && existing.data.length) {
    return { ok: false, reason: 'already_attributed' };
  }

  const ins = await rest('referrals', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify([
      {
        inviter_id: inviterId,
        invitee_id: inviteeId,
        code: String(code).trim().toUpperCase(),
        status: 'registered',
        invitee_email: inviteeEmail ? String(inviteeEmail).toLowerCase() : null,
      },
    ]),
  });
  if (!ins.ok) {
    // 并发下唯一索引冲突视为已归因
    if (String(ins.data && ins.data.code) === '23505') return { ok: false, reason: 'already_attributed' };
    return { ok: false, reason: 'insert_failed' };
  }

  const granted = await grantProDays(inviteeId, INVITEE_DAYS);
  if (!granted) {
    // 回滚归因记录，让前端下次进站时重试（否则用户会永久失去新人奖励）
    await rest(`referrals?id=eq.${encodeURIComponent(ins.data[0].id)}`, { method: 'DELETE' });
    return { ok: false, reason: 'grant_failed' };
  }
  return { ok: true, days: INVITEE_DAYS };
}

/** 付费触发：给邀请人发 30 天，同一被邀请人只发一次。 */
async function rewardInviterOnPaid(inviteeId) {
  const { ok, data } = await rest(
    `referrals?select=*&invitee_id=eq.${encodeURIComponent(inviteeId)}&status=eq.registered&limit=1`,
  );
  if (!ok || !Array.isArray(data) || !data[0]) return null;
  const row = data[0];

  const counted = await rest(
    `referrals?select=id&inviter_id=eq.${encodeURIComponent(row.inviter_id)}&status=eq.paid`,
  );
  const paidCount = counted.ok && Array.isArray(counted.data) ? counted.data.length : 0;
  if (paidCount >= MAX_INVITER_REWARDS) {
    await rest(`referrals?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'capped', rewarded_at: new Date().toISOString() }),
    });
    return null;
  }

  const granted = await grantProDays(row.inviter_id, INVITER_DAYS);
  if (!granted) return null;

  await rest(`referrals?id=eq.${encodeURIComponent(row.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'paid',
      reward_days: INVITER_DAYS,
      rewarded_at: new Date().toISOString(),
    }),
  });
  return { inviterId: row.inviter_id, days: INVITER_DAYS };
}

async function stats(inviterId) {
  const { ok, data } = await rest(
    `referrals?select=status,reward_days&inviter_id=eq.${encodeURIComponent(inviterId)}`,
  );
  if (!ok || !Array.isArray(data)) return { invited: 0, paid: 0, daysEarned: 0 };
  const paid = data.filter((r) => r.status === 'paid');
  return {
    invited: data.length,
    paid: paid.length,
    daysEarned: paid.reduce((sum, r) => sum + (Number(r.reward_days) || 0), 0),
  };
}

module.exports = {
  INVITEE_DAYS,
  INVITER_DAYS,
  MAX_INVITER_REWARDS,
  ensureCode,
  codeToUserId,
  grantProDays,
  attribute,
  rewardInviterOnPaid,
  stats,
};
