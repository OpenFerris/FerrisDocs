---
title: Secrets
description: Recoverable encryption of Secret fields — AEAD key, rotation, environment variables and diagnosis.
---

**`Secret` fields** store credentials encrypted and recoverable inside the
database, so that a connector, a webhook or an SMTP client can sign or
authenticate with the real value without exposing it on every read.

## `[secrets]` section

`[secrets]` installs the key that encrypts fields of type `Secret`.

```toml
[secrets]
key = "32-bytes-as-64-hex-chars-or-base64"
previous_keys = []
```

| Key | Notes |
|---|---|
| `key` | 32 bytes in 64 hex or base64 (URL-safe or standard, with or without padding). |
| `previous_keys` | Previous keys, accepted only for decryption. |

`FERRIS_SECRET_KEY` (or `FERRIS_SECRETS__KEY`) is also accepted for the key, and
`FERRIS_SECRET_PREVIOUS_KEYS="previous-key-1,previous-key-2"` for the previous
ones.

### How it is stored

AES-256-GCM with a random 96-bit nonce per value. The stored text is a versioned
envelope:

```text
ferris:v1:<key-id>:<payload-base64url>
```

The `key-id` is the first 8 hex characters of `SHA-256(key)`. The DocType and the
field name are used as **associated data**: copying a ciphertext to another field
or another DocType fails authentication instead of decrypting in the wrong place.

Storing the same secret twice produces two different ciphertexts. The nonce is
never reused.

### `Password` versus `Secret`

| Field type | Storage | Normal read |
|---|---|---|
| `Password` | Argon2 hash, one-way | `********` |
| `Secret` | AES-256-GCM, recoverable | `********` |

A `Password` is used to verify a login: it never returns the plaintext. A
`Secret` is used for an OAuth `client_secret`, a webhook key or an SMTP password,
where the connector needs the real value to sign or authenticate. Declaring those
fields as `Password` makes every integration read `"********"` and fail silently.

The MFA TOTP secret (`User.mfa_secret`) is also a `Secret`. Enabling or rotating
MFA therefore requires the `[secrets]` key; without it the operation fails with
`KeyMissing` instead of storing the secret in clear.

The plaintext of a `Secret` is only handed to an engine context that called
`reveal_secrets()`, and it travels wrapped in `SecretValue`, with no `Display` or
`Serialize` and with a redacted `Debug`.

### Rotation

1. Generate a new key.
2. Put it in `key` and move the previous one to `previous_keys`.
3. Boot: new values are encrypted with the new key; the previous ones are
   decrypted with the one still installed.
4. Rewrite the rows (saving each document is enough) and remove the previous key
   from `previous_keys`.

A value whose `key-id` is no longer installed returns `UnknownKeyId`. A value that
is not a v1 envelope (for example, an Argon2 hash written when the field was a
`Password`) returns `NotRecoverable`. Neither becomes an empty string.

:::danger
Without the key, `Secret` fields **cannot be recovered**. Keep the key outside the
database backup and the repository, and keep the previous ones while a single row
remains unwritten.
:::

### Boot and diagnosis

- A **malformed** key is fatal: it stops the boot, because nothing written in that
  run could be decrypted afterwards.
- A **missing** key does not prevent serving: a warning is logged if the catalogue
  declares `Secret` fields; the first write or reveal fails with `KeyMissing`.
- `ferris doctor` checks the key and scans the stored documents for `Secret`
  fields that are not yet an encrypted envelope.

`ferris config show` prints the key as `<redacted>`, just like provider secrets,
which are also masked in `Debug` and in `ferris info`.
