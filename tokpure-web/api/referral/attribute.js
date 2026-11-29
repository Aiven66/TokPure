'use strict';

/**
 * POST /api/referral/attribute
 * body: { code: 'TPXXXXXXXX' }
 *
 * 被邀请人注册后由前端调用一次。成功即发放新人 7 天 Pro。
 * 幂等：同一账号重复调用返回 already_attributed，不会重复发放。
 */

const { configured, bearer, getAuthUser } = require('../_lib');
const { attribute } = require('../_referral');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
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
  // 无效码 / 自己邀请自己 / 已归因：都属于「不发放」，但不是服务故障
  res.status(200).json({ ok: false, reason: result.reason });
};
