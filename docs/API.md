# FormFlow API

Base path: `/api`. In production the API is reached on the same origin as the website, through Nginx (for example `http://<host>/api/...`). Clients must use relative paths.

## Conventions

1. All responses, including errors, are JSON (`Content-Type: application/json; charset=utf-8`).
2. Every response carries an `X-Request-Id` header. Nginx sets it from `$request_id`. A client may send its own `X-Request-Id` (8 to 128 characters from `A-Z a-z 0-9 . _ -`); anything else is replaced with a generated UUID. Quote this id when reporting a problem; it appears in the server logs.
3. Health and version responses send `Cache-Control: no-store`.
4. Timestamps are ISO 8601 in UTC, with milliseconds (`2026-12-04T02:51:47.241Z`).

### Error envelope

Every error uses the same shape. `details` is present only for validation errors.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "email", "message": "Must be a valid email address" }],
    "requestId": "36ddc5b11a7eeb8c4351d54f0a57d61e"
  }
}
```

| Code | HTTP status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | A field is missing, has the wrong type, fails a limit or format check, an unknown field is present, or the body is not a JSON object |
| `UNAUTHORIZED` | 401 | Admin API only: no valid session (not signed in, expired, signed out or account disabled) |
| `INVALID_CREDENTIALS` | 401 | Sign in (admin or user): wrong username, email or password, or the account is disabled (one message for all). Also a wrong current password when a user changes their password or deletes their account |
| `FORBIDDEN` | 403 | Admin API only: a state changing request that the browser marked as cross site |
| `INVALID_JSON` | 400 | The body is not valid JSON, or is a JSON primitive (for example `"text"`) |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | `Content-Type` is not `application/json`, or the charset or content encoding is unsupported |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than 16 kB (backend) or 32 kB (Nginx) |
| `NOT_FOUND` | 404 | Unknown path under `/api` |
| `METHOD_NOT_ALLOWED` | 405 | Known path, wrong method. The `Allow` header lists the allowed methods |
| `RATE_LIMITED` | 429 | Too many submissions, failed sign ins, registrations or password changes from one client IP. `Retry-After` gives seconds to wait |
| `SERVICE_UNAVAILABLE` | 503 | The database (or the backend behind Nginx) is unreachable. `Retry-After: 5` |
| `INTERNAL_ERROR` | 500 | Unexpected failure. The message is always generic; details are only in the server log |

Error responses never contain stack traces, connection strings, credentials or internal file paths.

## Endpoints

### `GET /api/health`

API status plus a real database round trip (`admin.ping`, bounded to 1 second).

`200 OK` when the API and the database are both up:

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
X-Request-Id: 04f51769851ffb9866bd19f22caf62ef

{"status":"ok","checks":{"database":"up"},"uptime":27.631739433,"timestamp":"2026-12-04T02:51:47.112Z"}
```

`503 Service Unavailable` when the database is unreachable. The API never reports full health in this state:

```http
HTTP/1.1 503 Service Unavailable
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"status":"degraded","checks":{"database":"down"},"uptime":20.003574205,"timestamp":"2026-12-04T02:52:40.873Z"}
```

`uptime` is the API process uptime in seconds.

### `GET /api/health/live`

Liveness only: `200` whenever the process can serve HTTP. It never touches the database. The backend container `HEALTHCHECK` uses this endpoint, so a database outage does not cause container restarts.

```http
HTTP/1.1 200 OK

{"status":"ok","uptime":1.046674305,"timestamp":"2026-12-03T21:56:42.057Z"}
```

### `GET /api/version`

Release information, taken only from environment variables that CI/CD bakes into the image (`APP_VERSION`, `GIT_SHA`, `BUILD_TIME`) and from `NODE_ENV`. Unset values fall back to `0.0.0-dev`, `unknown` and `unknown`.

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"version":"1.0.0","commit":"f842d14e07ab13079d00873853c82c343ba8ee95","buildTime":"2026-12-04T09:45:49Z","environment":"production"}
```

### `POST /api/submissions`

Stores a contact form submission from a signed in user (D-66).

Request requirements:

1. A valid user session cookie (`ff_user_session`). Without one, or with an expired, revoked or unknown one, the answer is `401 UNAUTHORIZED` "Please sign in to continue" and nothing is stored. A staff session is not a user session. The session is checked before the body is read, and a request from another site gets `403 FORBIDDEN`, as on `/api/auth`.
2. `Content-Type: application/json` (a `charset=utf-8` parameter is accepted).
3. Body is a JSON object with exactly these fields. Unknown fields are rejected.
4. Every value must be a string. Objects, arrays, numbers, booleans and `null` are rejected, which blocks operator injection such as `{"email": {"$gt": ""}}`.

| Field | Normalisation (applied before checks) | Rules |
|---|---|---|
| `name` | Trimmed; runs of whitespace collapsed to one space | Required, 2 to 100 characters |
| `email` | Trimmed; lowercased | Required, at most 254 characters, valid email address |
| `message` | Trimmed (inner line breaks kept) | Required, 10 to 2000 characters |

Lengths are counted in Unicode characters (an emoji counts as one). The same limits are enforced by the request schema and by CHECK constraints in PostgreSQL, which count the same way. The browser form counts with JavaScript `string.length`, where an emoji counts as two, so it can be slightly stricter near the maximum and slightly looser near the minimum; the API is the authority. They are defined once per tier in `backend/src/validation/submissionLimits.js` and `frontend/src/validation/limits.js`.

Rate limit: `RATE_LIMIT_MAX` requests (default 10) per `RATE_LIMIT_WINDOW_MS` (default 60000 ms) per client IP. Every request to this endpoint counts, including rejected ones. Responses carry `RateLimit` and `RateLimit-Policy` headers (IETF draft 7).

#### `201 Created`

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"  John   Doe ","email":" John@Example.COM ","message":"I would like to know more about FormFlow."}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8
Location: /api/submissions/6b122ac3e0db20a6bb6a602d
RateLimit-Policy: 10;w=60
RateLimit: limit=10, remaining=9, reset=60

{"id":"01a2505b-a3f2-74f8-9b43-24973ddf72a0","name":"John Doe","email":"john@example.com","message":"I would like to know more about FormFlow.","createdAt":"2026-12-04T02:51:47.241Z"}
```

`id` is a UUID (version 7, so ids sort by creation time). Messages stored before 2026-12-07 had 24 character MongoDB ObjectIds; they were given new UUIDs when the data moved to PostgreSQL (docs/RUNBOOK.md, "Moving data from MongoDB"). The `Location` URL identifies the record, but there is deliberately no read endpoint (see below).

#### `400 Bad Request` (validation)

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"","email":"bad"}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"name","message":"Name is required"},{"field":"email","message":"Must be a valid email address"},{"field":"message","message":"Message is required"}],"requestId":"36ddc5b11a7eeb8c4351d54f0a57d61e"}}
```

One entry per invalid field. Possible messages:

| Field | Messages |
|---|---|
| `name` | `Name is required`, `Name must be a string`, `Name must be at least 2 characters`, `Name must be at most 100 characters` |
| `email` | `Email is required`, `Email must be a string`, `Email must be at most 254 characters`, `Must be a valid email address` |
| `message` | `Message is required`, `Message must be a string`, `Message must be at least 10 characters`, `Message must be at most 2000 characters` |
| any unknown key | `Unknown field` |
| `body` | `Request body must be a JSON object` (array, `null` and similar) |

Operator injection attempt:

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"Eve Example","email":{"$gt":""},"message":"Injection attempt payload"}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"email","message":"Email must be a string"}],"requestId":"7843b1148f2ff8ea2b4b5cf9b727ce68"}}
```

#### `400 Bad Request` (malformed JSON)

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name": "John",
```

```json
{"error":{"code":"INVALID_JSON","message":"Request body is not valid JSON","requestId":"3a899268-92c1-4af5-a74b-331502b3fd7e"}}
```

#### `413 Payload Too Large`

```json
{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Request body is too large","requestId":"0bd26b5c1faa3adfceea34c6e3760188"}}
```

#### `415 Unsupported Media Type`

```http
POST /api/submissions HTTP/1.1
Content-Type: text/plain

hi
```

```http
HTTP/1.1 415 Unsupported Media Type
Accept-Post: application/json

{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json","requestId":"70dfa8a7-884b-45ce-8e9c-69549a6b795a"}}
```

#### `429 Too Many Requests`

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 42

{"error":{"code":"RATE_LIMITED","message":"Too many submissions. Please wait a moment and try again.","requestId":"..."}}
```

#### `503 Service Unavailable`

Returned within about 50 ms when the database is down (requests are never queued), and by Nginx when the backend container is unreachable.

```http
HTTP/1.1 503 Service Unavailable
Retry-After: 5

{"error":{"code":"SERVICE_UNAVAILABLE","message":"The service is temporarily unavailable. Please try again shortly.","requestId":"c622967c42e271264dce633ca4d6df40"}}
```

#### `500 Internal Server Error`

```json
{"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred","requestId":"..."}}
```

### Routing errors

```http
GET /api/does-not-exist HTTP/1.1

HTTP/1.1 404 Not Found
{"error":{"code":"NOT_FOUND","message":"The requested resource was not found","requestId":"..."}}
```

```http
DELETE /api/health HTTP/1.1

HTTP/1.1 405 Method Not Allowed
Allow: GET, HEAD
{"error":{"code":"METHOD_NOT_ALLOWED","message":"Method DELETE is not allowed on this resource","requestId":"..."}}
```

| Path | Allowed methods |
|---|---|
| `/api/health`, `/api/health/live`, `/api/version` | `GET`, `HEAD` |
| `/api/submissions` | `POST` |
| `/api/submissions/<id>` | none (`405` with an empty `Allow` header) |

## Admin API

Base path `/api/admin`. Used by the admin console at `/admin`; see `docs/DECISIONS.md` D-22 to D-27 for the design and `docs/RUNBOOK.md` for account management.

Rules for every admin route:

1. Every response sends `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
2. Every route except sign in and sign out needs the session cookie `ff_admin_session`; without it the answer is `401 UNAUTHORIZED`.
3. `POST` requests must be `application/json`, and requests the browser marks as cross site (`Sec-Fetch-Site: cross-site` or `same-site`) get `403 FORBIDDEN`.
4. Unknown query parameters are rejected with `400 VALIDATION_ERROR`, one detail per problem.
5. If PostgreSQL is unreachable the answer is `503 SERVICE_UNAVAILABLE`, as for the public API.

| Method and path | Purpose |
|---|---|
| `POST /api/admin/session` | Sign in by username (scripts; people use `POST /api/auth/login`) |
| `GET /api/admin/session` | Who is signed in |
| `DELETE /api/admin/session` | Sign out |
| `GET /api/admin/stats` | Headline numbers and messages per day |
| `GET /api/admin/submissions` | List, search, filter and page through messages |
| `GET /api/admin/submissions/export` | The same list as a CSV download |
| `GET /api/admin/submissions/<id>` | One message |
| `POST /api/admin/submissions/<id>/read` | Record that the message was opened |
| `POST /api/admin/submissions/read` | Record several messages as opened at once |
| `GET /api/admin/users` | List and search end user accounts |
| `POST /api/admin/users` | Create an account |
| `GET /api/admin/users/<id>` | One account with its message and session counts |
| `PATCH /api/admin/users/<id>` | Change display name, email or active state |
| `POST /api/admin/users/<id>/password` | Set a new password and end all sessions |
| `DELETE /api/admin/users/<id>` | Delete an account (its messages are kept, unlinked) |
| `POST /api/admin/users/<id>/deactivate` | Disable an account and end all its sessions |
| `POST /api/admin/users/<id>/reactivate` | Enable an account again |
| `GET /api/admin/activity` | Every account's activity, newest first |

Each route needs a capability, checked on the server (`backend/src/auth/permissions.js`). The `admin` role has all of them: `stats:read:global`, `submissions:read:any`, `submissions:export`, `submissions:mark-read`, `users:read`, `users:manage` and `activity:read:any`. A signed in admin without the capability gets `403 FORBIDDEN`.

### `POST /api/admin/session`

People sign in on the shared page with their email (`POST /api/auth/login`, D-71). This username sign in stays for scripts and for staff accounts that have no email yet.

```http
POST /api/admin/session HTTP/1.1
Content-Type: application/json

{"username":"admin","password":"<password>"}
```

```http
HTTP/1.1 200 OK
Set-Cookie: ff_admin_session=<43 character token>; Max-Age=28800; Path=/api/admin; Expires=...; HttpOnly; SameSite=Strict

{"user":{"username":"admin","email":"admin@example.com","role":"admin"},"expiresAt":"2026-12-07T19:55:22.141Z"}
```

The cookie also gets `Secure` when the request arrived over HTTPS (setting `SESSION_COOKIE_SECURE`). The username is not case sensitive. A wrong password, an unknown username and a disabled account all return the same answer:

```json
{"error":{"code":"INVALID_CREDENTIALS","message":"Incorrect username or password","requestId":"..."}}
```

Failed attempts are limited per IP (`LOGIN_RATE_LIMIT_MAX`, default 10 every 15 minutes); successful sign ins do not count. Beyond the limit: `429 RATE_LIMITED`.

### `GET /api/admin/session`

`200 {"user":{"username":"admin","email":"admin@example.com","role":"admin"},"expiresAt":"..."}` or `401 UNAUTHORIZED`. `email` is `null` for an account made before staff signed in by email.

### `DELETE /api/admin/session`

Deletes the session on the server and clears the cookie. Always `204 No Content`, even when there was no session.

### `GET /api/admin/stats?tz=<IANA time zone>`

`tz` (for example `Africa/Lagos`, default `UTC`) decides where each calendar day starts. An unknown zone is a `400` with detail `{"field":"tz","message":"Unknown time zone"}`.

```json
{"total":10,"unread":9,"today":1,"last7Days":10,"last30Days":10,
 "registeredUsers":3,"averageSecondsToRead":5400,
 "daily":[{"date":"2026-11-24","count":0}, "...", {"date":"2026-12-07","count":1}],
 "timeZone":"Africa/Lagos","generatedAt":"2026-12-07T11:55:22.261Z"}
```

`unread` counts messages no admin has opened yet. `daily` always has 14 entries, oldest first, ending today. `registeredUsers` counts every end user account, active or not. `averageSecondsToRead` is the mean time from receipt to first opening over every opened message, rounded to whole seconds, or `null` while nothing has been opened.

### `GET /api/admin/submissions`

| Parameter | Values | Default |
|---|---|---|
| `q` | Text found in the name, email or message, case insensitive, at most 100 characters. Matched literally (regex characters have no special meaning) | none |
| `status` | `all`, `new` (never opened) or `read` (opened) | `all` |
| `from`, `to` | ISO 8601 date and time with an offset, for example `2026-12-01T00:00:00.000Z`. Both ends are inclusive; `from` must not be after `to` | none |
| `sort` | `newest` or `oldest` | `newest` |
| `userId` | Only messages sent by this account (a UUID) | none |
| `sender` | `all`, `anonymous` (sent without an account) or `registered` (sent while signed in) | `all` |
| `page` | 1 or more | `1` |
| `pageSize` | `10`, `25`, `50` or `100` | `25` |

```json
{"items":[{"id":"019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05","name":"Amina Bello","email":"amina@example.com",
  "message":"Hello FormFlow, I would like a product demo next week.",
  "createdAt":"2026-12-04T09:52:40.820Z","readAt":null,"readBy":null,"userId":null}],
 "page":1,"pageSize":25,"total":10,"totalPages":1}
```

`readAt` and `readBy` are `null` until an admin opens the message. `userId` is the account that sent it, or `null` for an anonymous message. The CSV export accepts the same `userId` and `sender` filters; its columns are unchanged.

### `GET /api/admin/submissions/export`

Takes the same `q`, `status`, `from`, `to` and `sort` parameters (no paging) and returns at most 10,000 rows:

```http
HTTP/1.1 200 OK
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="formflow-messages-20261207-1155.csv"

"Reference","Received (UTC)","Name","Email","Message","Delivery","Opened (UTC)","Opened by"
"019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05","2026-12-07T09:51:07.663Z","Dummy Name","dummy@gmail.com","blahblahblah","Delivered","",""
```

The file starts with a UTF-8 byte order mark so spreadsheet programs read accents correctly. Every field is quoted, and values that start with `=`, `+`, `-`, `@`, tab or carriage return get a leading apostrophe so a spreadsheet never runs them as formulas.

### `GET /api/admin/submissions/<id>`

`200 {"item":{...same fields as in the list...}}`. An id that is not a UUID, or that does not exist, gives `404 NOT_FOUND` with the message `Message not found`.

### `POST /api/admin/submissions/<id>/read`

Body `{}`. Records the current admin and time as `readBy` and `readAt` the first time; later calls by anyone change nothing. Returns `200 {"item":{...}}` with the stored values, or `404`.

### `POST /api/admin/submissions/read`

Marks several messages as opened in one request (the bulk action of the messages screen). Needs `submissions:mark-read`; the cross site and JSON rules of the admin API apply.

```json
{"ids":["019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05","019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d06"]}
```

`ids` holds 1 to 100 UUIDs (`BULK_READ_MAX`); duplicates and letter case do not matter, any other field or a malformed id is `400 VALIDATION_ERROR`. Messages that are already opened keep their first `readAt` and `readBy`, and unknown ids are ignored, so repeating the request is harmless. The answer counts only the messages this request changed:

```json
{"updated":2}
```

The log line holds the admin's username and the two counts, never ids or message content.

## User accounts API

Visitors need an account to send a message: `POST /api/submissions` answers `401` without a user session (D-66). User accounts are separate from staff accounts: their own tables (`users`, `user_sessions`), their own cookie, and neither kind of session is accepted by the other's endpoints. Both sign in on the same page and the same endpoint, `POST /api/auth/login` (D-71); an email address belongs to a user or to a staff member, never both.

Rules for every route under `/api/auth`:

1. The session lives in the cookie `ff_user_session`: `HttpOnly`, `SameSite=Strict`, `Path=/api`, `Secure` over HTTPS (`SESSION_COOKIE_SECURE`), lifetime `USER_SESSION_TTL_HOURS` (default 24). The server stores only a SHA-256 hash of the token.
2. Every response sends `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
3. Requests that change something must not come from another site: a browser's `Sec-Fetch-Site` must be `same-origin` (or `none`). Browsers that do not send it must send an `Origin` matching the host. Otherwise `403 FORBIDDEN`.
4. Bodies must be `application/json` (else `415`), at most 4 KB, with no unknown fields (else `400 VALIDATION_ERROR`, one detail per problem).
5. Routes marked "signed in" answer `401 UNAUTHORIZED` without a valid session. If PostgreSQL is unreachable the answer is `503 SERVICE_UNAVAILABLE`.

Field rules:

| Field | Rules |
|---|---|
| `email` | Trimmed and lowercased; valid address; at most 254 characters |
| `displayName` | Whitespace collapsed; 2 to 100 characters |
| `password` (new) | 12 to 128 characters (Unicode characters, an emoji counts as one); no spaces at the start or end; no composition rules; refused if it is one of 1,000 very common passwords ("Password is too common; choose a stronger password") |

| Method and path | Signed in | Purpose | Success |
|---|---|---|---|
| `POST /api/auth/register` | No | Create an account | `202` |
| `POST /api/auth/login` | No | Sign in, users and staff | `200`, sets the user or the staff cookie |
| `POST /api/auth/logout` | No | Sign out this browser | `204`, clears the cookie |
| `GET /api/auth/me` | Yes | The signed in user | `200` |
| `PATCH /api/auth/me` | Yes | Change display name, theme or time zone | `200` |
| `POST /api/auth/password` | Yes | Change the password | `200`, sets a new cookie |
| `GET /api/auth/sessions` | Yes | Active sessions | `200` |
| `DELETE /api/auth/sessions` | Yes | Sign out everywhere | `204`, clears the cookie |
| `DELETE /api/auth/sessions/<id>` | Yes | End one session | `204` (clears the cookie when it is the current one) |
| `DELETE /api/auth/account` | Yes | Delete the account | `204`, clears the cookie |

### `POST /api/auth/register`

```json
{"email":"ada@example.com","displayName":"Ada Lovelace","password":"correct horse battery staple"}
```

Always `202` with the same body, whether or not the address was already registered (as a user or as a staff member), so the endpoint cannot be used to find out who has an account. An existing account is never changed, and no user account is created for a staff address. The work done (one password hash) is the same in both cases, so timing does not tell either.

```json
{"message":"If this email is not already registered, your account has been created. You can now sign in."}
```

Errors: `400 VALIDATION_ERROR` with field details, `429 RATE_LIMITED` beyond `REGISTER_RATE_LIMIT_MAX` requests (default 5) every 15 minutes per IP. Every attempt counts.

### `POST /api/auth/login`

```json
{"email":"ada@example.com","password":"correct horse battery staple"}
```

The one sign in for everyone (D-71). The address is checked against the active staff accounts first, then the user accounts, and `realm` says which one matched.

A user gets the user cookie `ff_user_session`:

```json
{"realm":"user","user":{"id":"019af2...","email":"ada@example.com","displayName":"Ada Lovelace","role":"user","emailVerifiedAt":null,"theme":"system","timeZone":"UTC","createdAt":"2026-12-08T09:10:11.000Z"},"expiresAt":"2026-12-09T09:10:11.000Z","emailVerificationEnabled":false}
```

A staff member gets the staff cookie `ff_admin_session` instead, exactly as from `POST /api/admin/session`, and no user cookie:

```json
{"realm":"staff","user":{"username":"admin","email":"admin@example.com","role":"admin"},"expiresAt":"2026-12-08T17:10:11.000Z"}
```

A failed sign in checks a password hash for both kinds of account, so the time taken does not tell whether the address belongs to staff, a user or nobody. A staff account without an email cannot sign in here until `node src/admin.js set-email` gives it one.

A new session token is issued at every sign in, and a session the browser already held ends. Expired sessions of all users are deleted at the same time. Unknown email, wrong password and disabled account all give the same answer: `401 INVALID_CREDENTIALS` "Incorrect email or password". Failed attempts are limited per IP (`USER_LOGIN_RATE_LIMIT_MAX`, default 5 every 15 minutes); successful sign ins do not count.

### `GET /api/auth/me`

The same `user`, `expiresAt` and `emailVerificationEnabled` fields as the sign in answer. `theme` (`system`, `light` or `dark`, default `system`) and `timeZone` (an IANA name, default `UTC`) are the account's display preferences: the dashboard applies the theme on every device and shows times in that zone.

### `PATCH /api/auth/me`

```json
{"displayName":"Ada King","theme":"dark","timeZone":"Africa/Lagos"}
```

Every field is optional, but at least one must be sent (otherwise `400` "Nothing to update"). `displayName` follows the registration rules, `theme` must be `system`, `light` or `dark`, and `timeZone` must be a time zone the server knows, at most 64 characters ("Unknown time zone"). Any other field, such as `email`, `role` or `active`, is `400 VALIDATION_ERROR`: the address and the password cannot be changed here. The database refuses an invalid theme or zone as well (CHECK constraints). Answers `200` with the same body as `GET /api/auth/me`. A deactivated account gets `401`. The log line names the changed fields, never their values.

### `POST /api/auth/password`

```json
{"currentPassword":"correct horse battery staple","newPassword":"another strong passphrase 99"}
```

`200` with `user` and `expiresAt`. Every session of the account ends, including the current one, and a fresh session cookie is set, so other devices must sign in again. A wrong current password gives `401 INVALID_CREDENTIALS` "Current password is incorrect". Attempts are limited per IP (`PASSWORD_CHANGE_RATE_LIMIT_MAX`, default 5 every 15 minutes).

### `GET /api/auth/sessions`

```json
{"items":[{"id":"019af2...","userAgentLabel":"Chrome on Linux","createdAt":"...","lastSeenAt":"...","expiresAt":"...","current":true}]}
```

Newest activity first. `userAgentLabel` is only a browser and operating system family; the raw browser header and the IP address are never stored. An id that is not a UUID, belongs to another account or does not exist gives `404 NOT_FOUND` on `DELETE /api/auth/sessions/<id>`.

### `DELETE /api/auth/account`

```json
{"password":"correct horse battery staple"}
```

`204`. Deletes the account and all its sessions. Messages the user sent stay with the staff, no longer linked to any account (`user_id` becomes empty). A wrong password gives `401 INVALID_CREDENTIALS` "Incorrect password".

### Linking messages to an account

`POST /api/submissions` needs a valid user session (D-66), and every new message is linked to that account (`user_id`). Without a session the request is refused with `401` and nothing is stored. Messages stored anonymously before this rule stay anonymous. The account is never taken from the body: `user_id`, `userId` or any other extra field is rejected with `400 VALIDATION_ERROR`, as before. Messages sent before an account existed are never linked, not even when the email address matches.

### Email verification

There is no mail service yet, so addresses are not verified: `emailVerifiedAt` stays `null` and `emailVerificationEnabled` is `false` (`EMAIL_VERIFICATION_ENABLED`). Anything that depends on a verified address, such as linking messages sent before the account existed, stays off.

## User dashboard API

The signed in user's own data, under `/api/me`. Every route is `GET` only (`405` otherwise), needs a user session (`401 UNAUTHORIZED` without one; an admin session does not count), and answers `Cache-Control: no-store`. The account always comes from the session. If PostgreSQL is unreachable the answer is `503 SERVICE_UNAVAILABLE`. Nothing under `/api/me` changes read tracking.

| Method and path | Capability | Purpose |
|---|---|---|
| `GET /api/me/submissions` | `submissions:read:own` | The user's messages, newest first |
| `GET /api/me/submissions/<id>` | `submissions:read:own` | One of the user's messages |
| `GET /api/me/stats` | `stats:read:own` | Totals, time until read, messages per week |

### `GET /api/me/submissions`

| Parameter | Values | Default |
|---|---|---|
| `q` | Text in the message, case insensitive, at most 100 characters, matched literally | none |
| `status` | `all`, `unread` (not yet opened by staff) or `read` | `all` |
| `from`, `to` | ISO 8601 date and time with an offset; both inclusive; `from` not after `to` | none |
| `limit` | 1 to 50 | `20` |
| `cursor` | The `nextCursor` of the previous page | none (first page) |

```json
{"items":[{"id":"019af2...","name":"Ada Lovelace","email":"ada@example.com","message":"Hello, I have a question about pricing.",
  "createdAt":"2026-12-08T09:30:00.000Z","delivery":"delivered","status":"read","readAt":"2026-12-08T11:02:13.120Z"}],
 "nextCursor":"eyJ0IjoiMjAyNi0xMi0wOFQwOTozMDowMC4wMDBaIiwiaSI6IjAxOWFmMi4uLiJ9"}
```

Pages are keyset based: pass `nextCursor` back as `cursor` until it is `null`. Messages added meanwhile never cause repeats or gaps. A cursor is opaque; a changed or invented one gives `400 VALIDATION_ERROR` on `cursor`. Users see when staff read their message, but never which staff member.

### `GET /api/me/submissions/<id>`

`200` with `{"item":{...}}` in the same shape. A message of another account answers exactly like one that does not exist: `404 NOT_FOUND` "Message not found", so ids cannot be probed.

### `GET /api/me/stats?tz=<IANA time zone>&weeks=<1 to 52>`

```json
{"total":25,"read":20,"unread":5,"averageSecondsToRead":5400,
 "weekly":[{"weekStart":"2026-11-30","count":3},{"weekStart":"2026-12-07","count":2}],
 "timeZone":"Africa/Lagos","generatedAt":"2026-12-08T12:00:00.000Z"}
```

Weeks run Monday to Sunday in the given time zone (default `UTC`, 12 weeks, oldest first). `averageSecondsToRead` is `null` until a message has been read. `tz` follows the same rules as the admin stats: IANA names only.

There is no `/api/me/activity` any more (`404`): the activity feed is for staff, `GET /api/admin/activity` (D-72).

## Admin user management

### `GET /api/admin/users`

| Parameter | Values | Default |
|---|---|---|
| `q` | Text in the email or display name, matched literally | none |
| `status` | `all`, `active` or `inactive` | `all` |
| `limit` | 1 to 100 | `25` |
| `cursor` | The `nextCursor` of the previous page | none |

```json
{"items":[{"id":"019af2...","email":"ada@example.com","displayName":"Ada Lovelace","role":"user","active":true,
  "emailVerifiedAt":null,"lastLoginAt":"2026-12-08T09:29:51.004Z","createdAt":"2026-12-08T09:10:11.000Z"}],
 "nextCursor":null}
```

Newest accounts first. Password hashes are never returned.

### `GET /api/admin/users/<id>`

`{"item":{...}}` with the same fields plus `submissionCount` and `activeSessions`. Unknown or malformed ids give `404 NOT_FOUND` "User not found".

### `POST /api/admin/users/<id>/deactivate` and `/reactivate`

Body `{}` (anything else is `400`); the usual cross site and JSON rules of the admin API apply. Deactivating sets `active` to false and ends every session of the account in the same transaction, so the person is signed out at once and cannot sign in. Reactivating allows sign in again. Both answer `200` with the account as in `GET /api/admin/users/<id>`, and repeating them is harmless. Each change is logged with the action, the admin's id and the account's id only.

### `POST /api/admin/users`

Body `{"email","displayName","password","active"?}`. The fields follow the registration rules (email trimmed and lowercased, display name 2 to 100 characters with whitespace collapsed, password policy of `/api/auth/register`); `active` is optional and defaults to `true`. Any other field, such as `role` or `passwordHash`, is `400 VALIDATION_ERROR`. Answers `201` with `Location: /api/admin/users/<id>` and `{"item":{...}}` as in `GET /api/admin/users/<id>`. A taken address gives `409 CONFLICT` with a `details` entry for `email` (staff may know an address exists; the public registration never says so). An `account_created` event goes to the person's activity feed.

### `PATCH /api/admin/users/<id>`

Body with at least one of `email`, `displayName` and `active` (otherwise `400` "Nothing to update"); same rules as above. A changed email clears `emailVerifiedAt`. `active: false` ends every session, like `/deactivate`. Role and password cannot be changed here (`400`). Answers `200` with the account, `404` for an unknown id and `409 CONFLICT` for a taken email. The log line lists the changed field names, never their values.

### `POST /api/admin/users/<id>/password`

Body `{"password"}` following the password policy. Replaces the password, ends every session of the account and adds a `password_changed` event to its activity feed. Answers `204`, or `404` for an unknown id. For people who lost their password while there is no reset by email.

### `DELETE /api/admin/users/<id>`

No body. Deletes the account with its sessions and activity (cascade). Its messages stay for staff with `userId` set to `null`, exactly as when people delete their own account. Answers `204`, then `404` for the same id. The cross site check applies.

Creating an account, or changing its email, with an address that belongs to a staff member answers `409 CONFLICT` on `email`, as for a taken address.

All four answer `401` without a staff session (a user session is not one) and `403` for a cross site request, and each change is logged with the action (`user.create`, `user.update`, `user.password_reset`, `user.delete`), the admin's id and the account's id only.

## Activity feed

### `GET /api/admin/activity`

Every account's activity in one list, newest first (D-72). Needs `activity:read:any`. `GET` only.

| Parameter | Values | Default |
|---|---|---|
| `userId` | One account's id | everyone |
| `type` | `account_created`, `signed_in`, `password_changed`, `session_revoked`, `signed_out_everywhere`, `submission_sent` or `submission_read` | every type |
| `limit` | 1 to 100 | `25` |
| `cursor` | The `nextCursor` of the previous page | none |

```json
{"items":[
  {"key":"019af2...:read","type":"submission_read","at":"2026-12-08T11:02:13.120Z",
   "user":{"id":"019af1...","email":"ada@example.com","displayName":"Ada Lovelace"},"submissionId":"019af2...","readBy":"admin"},
  {"key":"019af2...:sent","type":"submission_sent","at":"2026-12-08T09:30:00.000Z",
   "user":{"id":"019af1...","email":"ada@example.com","displayName":"Ada Lovelace"},"submissionId":"019af2..."},
  {"key":"019af2...","type":"signed_in","at":"2026-12-08T09:29:51.004Z",
   "user":{"id":"019af1...","email":"ada@example.com","displayName":"Ada Lovelace"}}],
 "nextCursor":"eyJ0Ijoi..."}
```

The account events come from `user_events`; `submission_sent` and `submission_read` come from the messages themselves (when they were sent, and when staff first opened them, with `readBy`). `key` is unique within the feed. A message sent before sign in was required has `"user":null` and the sender's `senderName`. Pages are keyset based, so new activity never causes repeats or gaps. Account events are kept for 365 days, and they are deleted with the account. Nothing about where people were or which device they used is stored or returned.

## Out of scope

There are no update or delete endpoints for submissions, and the public API still has no read access: `/api/submissions/<id>` answers `405` to every method. Reading is only possible for signed in admins, through the admin API above.

## Stored data

PostgreSQL database `formflow`, table `submissions`:

| Column | Type | Rules (CHECK constraints) |
|---|---|---|
| `id` | uuid, primary key | UUID version 7, set by `uuidv7()`. Exposed as `id` |
| `name` | text | 2 to 100 characters, no leading or trailing spaces |
| `email` | text | at most 254 characters, lowercase, `x@y.z` shape |
| `message` | text | 10 to 2000 characters, no leading or trailing spaces |
| `schema_version` | smallint | `1` |
| `created_at` | timestamptz(3) | UTC, set on insert |
| `updated_at` | timestamptz(3) | UTC, set on every change |
| `read_at` | timestamptz(3), nullable | When an admin first opened the message |
| `read_by` | varchar(64), nullable | Username of that admin. `read_at` and `read_by` are both set or both empty |

`user_id` (uuid, nullable): the account that sent the message, set only from a signed in session. It becomes empty when that account is deleted (ON DELETE SET NULL). Index `submissions_user_id_created_at_id_idx` (`user_id, created_at DESC, id DESC`).

Columns not listed cannot be written. Indexes: `submissions_created_at_id_idx` (`created_at DESC, id DESC`, serves the admin list in both orders), `submissions_email_created_at_idx` (`email, created_at DESC`) and `submissions_read_at_id_idx` (`read_at DESC, id DESC` where `read_at` is set, for the activity feed).

The admin console uses two more tables:

| Table | Columns | Keys and indexes |
|---|---|---|
| `admin_users` | `id`, `username` (lowercase, 3 to 64 characters), `email` (nullable, lowercase, at most 254, the sign in address), `password_hash` (scrypt, never returned by any API), `role` (`admin`), `active`, `last_login_at`, `created_at`, `updated_at` | `admin_users_username_key` and `admin_users_email_key` (unique), check `admin_users_email_check` |
| `admin_sessions` | `id`, `token_hash` (SHA-256 of the cookie token), `user_id`, `expires_at`, `last_seen_at`, `created_at` | `admin_sessions_token_hash_key` (unique), foreign key to `admin_users` with ON DELETE CASCADE, indexes on `user_id` and `expires_at` |

User accounts use two more tables:

| Table | Columns | Keys and indexes |
|---|---|---|
| `users` | `id`, `email` (lowercase, at most 254), `display_name` (2 to 100, trimmed), `password_hash` (scrypt, never returned), `role` (`user`), `active`, `email_verified_at`, `theme` (`system`, `light` or `dark`), `time_zone` (IANA name shape, at most 64), `last_login_at`, `created_at`, `updated_at` | `users_email_key` (unique), checks `users_theme_check` and `users_time_zone_check` |
| `user_sessions` | `id`, `token_hash` (SHA-256 of the cookie token), `user_id`, `user_agent_label` (browser and OS family only), `created_at`, `last_seen_at`, `expires_at` | `user_sessions_token_hash_key` (unique), foreign key to `users` with ON DELETE CASCADE, indexes on `user_id` and `expires_at` |
| `user_events` | `id`, `user_id`, `type` (one of the account event types listed under the activity feed), `created_at`. No other data | Foreign key to `users` with ON DELETE CASCADE, indexes on (`user_id`, `created_at DESC`, `id DESC`) and (`created_at DESC`, `id DESC`) for the staff feed |

Applied migrations are recorded in `drizzle.__drizzle_migrations`.
