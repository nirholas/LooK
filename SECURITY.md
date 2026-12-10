# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 2.x.x   | :white_check_mark: |
| < 2.0   | :x:                |

## Reporting a Vulnerability

If you discover a security vulnerability in LooK, please report it by emailing security@nichbot.dev (or open a private security advisory on GitHub).

**Please do not report security vulnerabilities through public GitHub issues.**

### What to include

- Type of issue (e.g., command injection, path traversal, API key exposure)
- Full paths of source file(s) related to the issue
- Location of affected source code (tag/branch/commit or direct URL)
- Step-by-step instructions to reproduce the issue
- Proof-of-concept or exploit code (if possible)
- Impact of the issue

### Response Timeline

- **Initial Response**: Within 48 hours
- **Status Update**: Within 7 days
- **Fix Timeline**: Depends on severity
  - Critical: 24-48 hours
  - High: 7 days
  - Medium: 30 days
  - Low: 90 days

## Security Best Practices

When using LooK:

1. **API Keys**: Never commit your `OPENAI_API_KEY` to version control
2. **Output Files**: Demo videos may contain sensitive UI data - review before sharing
3. **URLs**: Be cautious when recording URLs that require authentication
4. **Temp Files**: LooK cleans up temp files automatically, but verify in `/tmp`

<!-- pq-crypto:start -->
## Cryptography and post-quantum readiness

Reviewed 2026-12-10 against NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), NIST IR 8547 and NSA CNSA 2.0.

| Area | What this repository uses | Quantum status |
|---|---|---|
| Transport (Node.js) | TLS comes from the OpenSSL bundled with Node. `engines.node` is `^22.20.0 \|\| >=24.5.0`. | Node 22.20+ and 24.5+ bundle OpenSSL 3.5, which offers the hybrid X25519MLKEM768 key exchange (X25519 plus ML-KEM-768, FIPS 203) by default. Node 18 and 20 are end of life and bundle OpenSSL 3.0, which cannot negotiate it. |
| Session tokens (JWT) | HS256 JWTs signed with `jsonwebtoken`. `JWT_SECRET` must be at least 32 characters: the server refuses to start in production without one, and outside production it mints a random 32-byte per-process secret. There is no built-in default. Signing and verification both pin `algorithms: ['HS256']`, so `alg: none` and other algorithms are rejected. | HMAC-SHA-256 is symmetric and keeps a comfortable margin against quantum attack (Grover halves the effective strength to 128 bits). No migration needed. |
| Passwords and API keys | Passwords use bcrypt (12 rounds, `bcryptjs`). API keys are `lk_live_` plus 24 bytes from `crypto.randomBytes`, stored only as a SHA-256 hash. Session tokens are 32 bytes from `crypto.randomBytes`. | Nothing to migrate. All secrets come from a CSPRNG and no secret is stored in plaintext. |
| Application signatures and key exchange | None. LooK does not sign or encrypt application payloads with asymmetric keys. Transport security is TLS, terminated by the runtime or the host in front of it. | Nothing to migrate. TLS key exchange follows the Node release in use (see the Transport row). |

Dates that apply: NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable signatures and key establishment (RSA, ECDSA, EdDSA, ECDH) after 2030 and disallows them after 2035, and disallows 112-bit symmetric ciphers in 2030. CNSA 2.0 requires quantum-resistant algorithms in new US National Security System acquisitions from 2027-01-01. AES-256 and SHA-256 or stronger keep their security margin against quantum search.

Report a weakness in this section the same way as any other vulnerability. To re-run the scan: `node scripts/pq-scan.mjs <path-to-this-repo>` from [nirholas/three.ws](https://github.com/nirholas/three.ws).
<!-- pq-crypto:end -->
