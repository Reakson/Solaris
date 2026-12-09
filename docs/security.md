# Encryption format and trust model

## Envelope v1

| Field | Encoding / meaning |
| --- | --- |
| `envelope_version` | Integer `1`; unknown versions fail closed in the client |
| `content_iv`, `name_iv` | Base64, standard alphabet, of two distinct 12-byte nonces |
| `encrypted_name` | Base64 of AES-256-GCM ciphertext and 16-byte tag for the UTF-8 filename |
| `wrapped_key` | Base64 of the RSA-3072-OAEP/SHA-256 wrapping of the raw 32-byte AES key for **one** recipient |
| `size` | Stored binary ciphertext length, including the 16-byte GCM tag |

The object body is the AES-GCM ciphertext and tag for the original bytes, not base64. The browser generates a new AES key and random 96-bit content IV for each upload. The filename IV is derived by flipping one bit of that IV: exactly two encryptions are permitted under this fresh key. The authenticated additional data is UTF-8 `solaris:v1:content` or `solaris:v1:name`, respectively. RSA public keys use base64 DER SubjectPublicKeyInfo, exponent 65537, with empty OAEP label.

The non-extractable RSA private `CryptoKey` stays in the enrolled browser profile's IndexedDB. The AES key is temporarily extractable where wrapping or rewrapping requires it. Signing in to a different browser can grant account access but does not give it this private key. No plaintext filenames, private keys, or unwrapped file keys are submitted to the API.

## What this protects

Passive exposure of stored file objects and wrapped keys alone does not reveal their plaintext. GCM verification detects modified file contents or filenames. The service still sees identities, organization membership, object sizes, access relationships, and timestamps. Passwords are hashed with Argon2id. Sessions use opaque high-entropy tokens with only their SHA-256 digests stored server-side, HttpOnly SameSite cookies, and a custom request header on mutations. The application expects a same-origin UI and API; do not enable arbitrary credentialed CORS.

## What this does not protect

An active service compromise can deliver malicious frontend JavaScript or substitute public keys in the recipient directory. v1 trusts the deployed frontend and the server's enrollment/directory binding; it does not provide independently verified recipient fingerprints, sender signatures, or rollback detection. Browser compromise can also use a non-extractable key via Web Crypto. Revocation cannot recall plaintext, previously obtained keys, or still-live signed URLs.

## Before using confidential business data

Decide and review an explicit customer recovery model; add MFA, login and registration abuse controls, and device replacement and member offboarding. Configure a real SMTP relay and verify the sender domain. The invitation link is a bearer credential: it binds the invited address and organization, requires an admin decision, and expires after 24 hours. The API stores only its digest; the mailbox contains the original link. New members start as Readers. Admins can change another member’s role after enrollment; each change is audited and does not itself grant access to a file. Account emails are unique across this pilot, and self-service organization creation does not verify ownership of the claimed email. There is no configurable retention policy or recovery escrow. Complete a security review, exercise backup restoration, and test production object-store policies, tenant quotas, monitoring, and TLS. The development stack is not a hardened SaaS deployment.
