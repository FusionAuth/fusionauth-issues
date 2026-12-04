# Triage #3606: inconclusive

Relates to #3606.

**Verdict:** inconclusive: requires a license.  
**Confidence:** high that licensing blocks this test; the reported bug remains unverified.

## Environment

Tested on 2026-12-04 using public `fusionauth/fusionauth-app` Docker images:

| Version | URL | Initial state | Database | Search |
| --- | --- | --- | --- | --- |
| 1.70.2 (reported) | `http://localhost:9012` | Started for this triage; image pulled successfully | PostgreSQL 16 (`postgres:16-bookworm`), `fa_reported` | Separate OpenSearch 2.11.0 (`search-reported`) |
| 1.71.1 (`latest` at test time) | `http://localhost:9011` | Already running and responding | PostgreSQL 16, `fa_latest` | OpenSearch 2.11.0 (`search-latest`) |

Versions were read from `GET /api/status`, not inferred from the image tags. Both instances use the repository's existing triage Compose configuration and kickstart user. Neither has a license activated. The probe uses Node.js 24.22.1 and built-in APIs only; no browser or additional dependencies are needed.

## Replication steps

These steps reproduce the **license blocker**, not the reported coordinate corruption. Use disposable, unlicensed instances. All API requests below send `Authorization: $API_KEY`; POST requests also send `Content-Type: application/json`. Set `API_KEY` to the existing triage superuser key; do not put it in tracked files.

1. Check the latest instance:

   ```sh
   curl -s -H "Authorization: $API_KEY" \
     http://localhost:9011/api/system-configuration
   ```

   This returned HTTP 200; no latest-instance startup command was needed.

2. Start the reported version using the existing Compose file:

   ```sh
   REPORTED_VERSION=1.70.2 docker compose -p triage \
     -f /home/runner/work/fusionauth-issues/fusionauth-issues/.github/triage/docker-compose.yml \
     --profile reported up -d fusionauth-reported
   ```

   This also starts the separate reported-version search service and reuses the running PostgreSQL container. Wait up to five minutes for this authenticated readiness request to succeed:

   ```sh
   curl -sf -H "Authorization: $API_KEY" \
     http://localhost:9012/api/system-configuration
   ```

3. Perform steps 4–7 on `BASE=http://localhost:9012` first, then repeat on `BASE=http://localhost:9011`. Obtain the version with:

   ```sh
   curl -s -H "Authorization: $API_KEY" "$BASE/api/status"
   ```

   Observed `version`: `1.70.2` and `1.71.1`, respectively.

4. Attempt `POST $BASE/api/tenant` with the following JSON. Use `PORT=9012` for the first instance and `PORT=9011` for the second; replace the placeholders before sending:

   ```json
   {
     "tenant": {
       "name": "issue-3606-PORT",
       "issuer": "http://localhost:PORT",
       "webAuthnConfiguration": {
         "enabled": true,
         "relyingPartyId": "localhost",
         "bootstrapWorkflow": {
           "enabled": true,
           "authenticatorAttachmentPreference": "platform",
           "userVerificationRequirement": "required"
         }
       }
     }
   }
   ```

   Both return HTTP 400 with `[notLicensed]tenant.webAuthnConfiguration.enabled`. No tenant is created. Initial manual attempts used the same payload with names `issue-3606-reported` and `issue-3606-latest`; the result was identical.

5. Retrieve the existing kickstart user with `GET $BASE/api/user?email=admin%40example.com`:

   ```sh
   curl -s -H "Authorization: $API_KEY" \
     "$BASE/api/user?email=admin%40example.com"
   ```

   Both return HTTP 200. Record `user.id`:

   | Instance | Observed user Id |
   | --- | --- |
   | 1.70.2 | `db2e5593-ce4e-4169-9d32-49058693f4d4` |
   | 1.71.1 | `a491bf7b-5823-49cf-a0da-4da1751e35cd` |

   Fresh kickstarts can generate different Ids; use the returned value. No new user, application, or credential was created by this probe.

6. Attempt `POST $BASE/api/webauthn/register/start` with:

   ```json
   {
     "displayName": "Issue 3606 probe",
     "userId": "<user.id from step 5>",
     "workflow": "general"
   }
   ```

   Both return HTTP 400, including the general error `[notLicensed]` and the field error `[disabled]workflow`. This fallback attempt uses the existing user's default tenant, where WebAuthn is disabled; step 4 demonstrates why an enabled test tenant cannot be created.

7. Stop here. Neither server issued registration options. There is no attestation, stored public key, or assertion to compare, and no `/api/webauthn/register/complete` or `/api/webauthn/login` request was made.

The included script performs steps 3–7 sequentially on both instances, printing request bodies, response errors, and version information without printing the API key:

```sh
export API_KEY  # Set in the shell to the disposable triage instance's existing key.
node /home/runner/work/fusionauth-issues/fusionauth-issues/triage/issue-3606/repro.cjs \
  http://localhost:9012 http://localhost:9011
```

Exit status 0 means the expected license blockers were observed, **not** that the passkey bug was reproduced. The script asserts the specific license errors. It is not a full coordinate-corruption reproducer and must be extended to test credentials once licensing is available.

An additional diagnostic `GET http://localhost:9012/api/tenant` showed the default tenant's `webAuthnConfiguration.enabled` was `false`. `docker ps --format '{{.Names}} {{.Image}} {{.Status}}'` and the existing Compose configuration identified the database/search services.

## Results by version

| Version | Enable WebAuthn | Registration start | Coordinate corruption / login |
| --- | --- | --- | --- |
| 1.70.2 | HTTP 400, `[notLicensed]tenant.webAuthnConfiguration.enabled` | HTTP 400, `[notLicensed]` and `[disabled]workflow` | Not reached |
| 1.71.1 (latest) | HTTP 400, same license error | HTTP 400, same license and workflow errors | Not reached |

## Expected and actual

**Expected, per the issue:** registration should preserve all 32 bytes of each ES256 coordinate, including prefixes `ff80`–`ffff`, and a correctly signed assertion should authenticate. The issue alleges that an initial `ff` becomes `00` and login returns HTTP 404.

**Actual in this environment:** enabling WebAuthn fails before a passkey can be registered. Both versions returned this complete setup error:

```json
{"fieldErrors":{"tenant.webAuthnConfiguration.enabled":[{"code":"[notLicensed]tenant.webAuthnConfiguration.enabled","message":"You must activate the Reactor using a valid license before enabling WebAuthn."}]},"generalErrors":[]}
```

Both registration-start attempts returned:

```json
{"fieldErrors":{"workflow":[{"code":"[disabled]workflow","message":"The [general] workflow is disabled for this tenant."}]},"generalErrors":[{"code":"[notLicensed]","message":"You must activate the Reactor using a valid license before calling WebAuthn APIs."}]}
```

These are prerequisite failures, not evidence for or against the reported corruption. No conclusion about a fix in latest or the reported frequency can be drawn.

## Evidence and follow-up

- `repro.cjs`: runnable API probe used for both versions; its stdout contains the key lines and response bodies reproduced above.
- No screenshots: this attempt exercised APIs only, and the issue contains no attached screenshots.
- Public API documentation: [Start a WebAuthn Passkey Registration](https://fusionauth.io/docs/apis/webauthn/start-a-webauthn-passkey-registration). The public documentation source, read through GitHub, also states that platform passkeys require Licensed Community: [Configure Passkeys](https://github.com/FusionAuth/fusionauth-site/blob/main/astro/src/content/docs/authentication/passkeys/configure.mdx).

To finish triage, a licensed disposable environment is required on both versions. Then register an ordinary ES256 control key and keys with affected x and y prefixes, compare the attested coordinates to registration-complete output, and attempt correctly signed logins. None of those credential-level checks were possible here. No FusionAuth source changes were attempted.
