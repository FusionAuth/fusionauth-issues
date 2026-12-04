'use strict';

// Probe the prerequisite that blocks the coordinate-corruption reproduction.
// Run only against the disposable, unlicensed triage instances.
const assert = require('node:assert/strict');

const apiKey = process.env.API_KEY;
const bases = process.argv.slice(2);
if (!apiKey || bases.length === 0 ||
    bases.some(base => !/^http:\/\/localhost:901[12]$/.test(base))) {
  console.error('Usage: API_KEY=... node repro.cjs http://localhost:9012 http://localhost:9011');
  process.exit(1);
}

async function request(base, method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json'
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function probe(base) {
  console.log(`\nInstance: ${base}`);
  const status = await request(base, 'GET', '/api/status');
  assert.equal(status.status, 200, 'Instance must be healthy');
  console.log(`GET /api/status -> ${status.status}; version=${status.body.version}`);

  const tenantBody = {
    tenant: {
      name: `issue-3606-${new URL(base).port}`,
      issuer: base,
      webAuthnConfiguration: {
        enabled: true,
        relyingPartyId: 'localhost',
        bootstrapWorkflow: {
          enabled: true,
          authenticatorAttachmentPreference: 'platform',
          userVerificationRequirement: 'required'
        }
      }
    }
  };
  console.log(`POST /api/tenant request: ${JSON.stringify(tenantBody)}`);
  const tenant = await request(base, 'POST', '/api/tenant', tenantBody);
  console.log(`POST /api/tenant -> ${tenant.status}: ${JSON.stringify(tenant.body)}`);
  assert.equal(tenant.status, 400, 'This probe expects an unlicensed instance, not a full reproduction');
  assert.ok(tenant.body.fieldErrors?.['tenant.webAuthnConfiguration.enabled']
    ?.some(error => error.code === '[notLicensed]tenant.webAuthnConfiguration.enabled'),
  'Expected the WebAuthn license blocker');

  const user = await request(base, 'GET', '/api/user?email=admin%40example.com');
  assert.equal(user.status, 200, 'Kickstart user must exist');
  console.log(`GET /api/user?email=admin%40example.com -> ${user.status}; userId=${user.body.user.id}`);
  const startBody = {
    displayName: 'Issue 3606 probe',
    userId: user.body.user.id,
    workflow: 'general'
  };
  console.log(`POST /api/webauthn/register/start request: ${JSON.stringify(startBody)}`);
  const start = await request(base, 'POST', '/api/webauthn/register/start', startBody);
  console.log(`POST /api/webauthn/register/start -> ${start.status}: ${JSON.stringify(start.body)}`);
  assert.equal(start.status, 400, 'Expected registration to be blocked');
  assert.ok(start.body.generalErrors?.some(error => error.code === '[notLicensed]'),
    'Expected the WebAuthn API license blocker');
  console.log('INCONCLUSIVE: requires a license. No credential was registered or login tested.');
}

(async () => {
  for (const base of bases) await probe(base);
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
