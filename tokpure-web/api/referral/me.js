'use strict';

/**
 * GET /api/referral/me
 * 返回当前用户的邀请码、分享链接与邀请战绩。未迁移数据表时回 503，
 * 前端据此隐藏邀请模块，不影响其它功能。
 */

const { configured, bearer, getAuthUser } = require('../_lib');
const { ensureCode, stats, INVITEE_DAYS, INVITER_DAYS } = require('../_referral');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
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
};
