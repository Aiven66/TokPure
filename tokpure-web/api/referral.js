'use strict';

/**
 * /api/referral —— 邀请增长环（单函数合并 GET+POST）
 *
 * Hobby 计划每个 Deployment 最多 12 个 Serverless Function，
 * 因此把「读取邀请码」与「归因发奖」合并进同一个函数，按方法分流：
 *
 *   GET  → 返回邀请码、分享链接与战绩
 *   POST → body {code} 归因，成功给被邀请人发 7 天 Pro
 *
 * 未迁移数据表时统一回 503 referral_not_enabled，前端静默隐藏模块。
 */

const { configured, bearer, getAuthUser } = require('./_lib');
const { ensureCode, stats, attribute, INVITEE_DAYS, INVITER_DAYS } = require('./_referral');

async function handleGet(req, res, user) {
  const code = await ensureCode(user.id);
  if (!code) {
    res.status(503).json({ error: 'referral_not_enabled' });
    return;
  }
  const base = (process.env.SITE_ORIGIN || 'https://tokpure.clipopai.com').replace(/\/+$/, '');
  const s = await stats(user.id);
  res.status(200).json({
    code,
    url: `${base}/?ref=${code}`,
    inviteeDays: INVITEE_DAYS,
    inviterDays: INVITER_DAYS,
    ...s,
  });
}

async function handlePost(req, res, user) {
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  if (!/^TP[A-Z0-9]{8}$/.test(code)) {
    res.status(400).json({ error: 'invalid_code' });
    return;
  }

  const result = await attribute({
    inviteeId: user.id,
    inviteeEmail: user.email,
    code,
  });

  if (result.ok) {
    res.status(200).json({ ok: true, days: result.days });
    return;
  }
  if (result.reason === 'not_enabled') {
    res.status(503).json({ error: 'referral_not_enabled' });
    return;
  }
  // 无效码 / 自己邀请自己 / 已归因：属于「不发放」，不是服务故障
  res.status(200).json({ ok: false, reason: result.reason });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  if (!configured()) {
    res.status(503).json({ error: 'server_not_configured' });
    return;
  }

  const token = bearer(req);
  if (!token) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  const user = await getAuthUser(token);
  if (!user || !user.id) {
    res.status(401).json({ error: 'invalid_token' });
    return;
  }

  if (req.method === 'GET') return handleGet(req, res, user);
  return handlePost(req, res, user);
};
