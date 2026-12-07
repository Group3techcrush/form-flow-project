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
| `INVALID_CREDENTIALS` | 401 | Admin sign in only: wrong username or password, or the account is disabled (one message for all three) |
| `FORBIDDEN` | 403 | Admin API only: a state changing request that the browser marked as cross site |
| `INVALID_JSON` | 400 | The body is not valid JSON, or is a JSON primitive (for example `"text"`) |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | `Content-Type` is not `application/json`, or the charset or content encoding is unsupported |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than 16 kB (backend) or 32 kB (Nginx) |
| `NOT_FOUND` | 404 | Unknown path under `/api` |
| `METHOD_NOT_ALLOWED` | 405 | Known path, wrong method. The `Allow` header lists the allowed methods |
| `RATE_LIMITED` | 429 | Too many submissions, or too many failed admin sign ins, from one client IP. `Retry-After` gives seconds to wait |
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

Stores a contact form submission.

Request requirements:

1. `Content-Type: application/json` (a `charset=utf-8` parameter is accepted).
2. Body is a JSON object with exactly these fields. Unknown fields are rejected.
3. Every value must be a string. Objects, arrays, numbers, booleans and `null` are rejected, which blocks operator injection such as `{"email": {"$gt": ""}}`.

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
| `POST /api/admin/session` | Sign in |
| `GET /api/admin/session` | Who is signed in |
| `DELETE /api/admin/session` | Sign out |
| `GET /api/admin/stats` | Headline numbers and messages per day |
| `GET /api/admin/submissions` | List, search, filter and page through messages |
| `GET /api/admin/submissions/export` | The same list as a CSV download |
| `GET /api/admin/submissions/<id>` | One message |
| `POST /api/admin/submissions/<id>/read` | Record that the message was opened |

### `POST /api/admin/session`

```http
POST /api/admin/session HTTP/1.1
Content-Type: application/json

{"username":"admin","password":"<password>"}
```

```http
HTTP/1.1 200 OK
Set-Cookie: ff_admin_session=<43 character token>; Max-Age=28800; Path=/api/admin; Expires=...; HttpOnly; SameSite=Strict

{"user":{"username":"admin","role":"admin"},"expiresAt":"2026-12-07T19:55:22.141Z"}
```

The cookie also gets `Secure` when the request arrived over HTTPS (setting `SESSION_COOKIE_SECURE`). The username is not case sensitive. A wrong password, an unknown username and a disabled account all return the same answer:

```json
{"error":{"code":"INVALID_CREDENTIALS","message":"Incorrect username or password","requestId":"..."}}
```

Failed attempts are limited per IP (`LOGIN_RATE_LIMIT_MAX`, default 10 every 15 minutes); successful sign ins do not count. Beyond the limit: `429 RATE_LIMITED`.

### `GET /api/admin/session`

`200 {"user":{"username":"admin","role":"admin"},"expiresAt":"..."}` or `401 UNAUTHORIZED`.

### `DELETE /api/admin/session`

Deletes the session on the server and clears the cookie. Always `204 No Content`, even when there was no session.

### `GET /api/admin/stats?tz=<IANA time zone>`

`tz` (for example `Africa/Lagos`, default `UTC`) decides where each calendar day starts. An unknown zone is a `400` with detail `{"field":"tz","message":"Unknown time zone"}`.

```json
{"total":10,"unread":9,"today":1,"last7Days":10,"last30Days":10,
 "daily":[{"date":"2026-11-24","count":0}, "...", {"date":"2026-12-07","count":1}],
 "timeZone":"Africa/Lagos","generatedAt":"2026-12-07T11:55:22.261Z"}
```

`unread` counts messages no admin has opened yet. `daily` always has 14 entries, oldest first, ending today.

### `GET /api/admin/submissions`

| Parameter | Values | Default |
|---|---|---|
| `q` | Text found in the name, email or message, case insensitive, at most 100 characters. Matched literally (regex characters have no special meaning) | none |
| `status` | `all`, `new` (never opened) or `read` (opened) | `all` |
| `from`, `to` | ISO 8601 date and time with an offset, for example `2026-12-01T00:00:00.000Z`. Both ends are inclusive; `from` must not be after `to` | none |
| `sort` | `newest` or `oldest` | `newest` |
| `page` | 1 or more | `1` |
| `pageSize` | `10`, `25`, `50` or `100` | `25` |

```json
{"items":[{"id":"019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05","name":"Amina Bello","email":"amina@example.com",
  "message":"Hello FormFlow, I would like a product demo next week.",
  "createdAt":"2026-12-04T09:52:40.820Z","readAt":null,"readBy":null}],
 "page":1,"pageSize":25,"total":10,"totalPages":1}
```

`readAt` and `readBy` are `null` until an admin opens the message.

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

Columns not listed cannot be written. Indexes: `submissions_created_at_id_idx` (`created_at DESC, id DESC`, serves the admin list in both orders) and `submissions_email_created_at_idx` (`email, created_at DESC`).

The admin console uses two more tables:

| Table | Columns | Keys and indexes |
|---|---|---|
| `admin_users` | `id`, `username` (lowercase, 3 to 64 characters), `password_hash` (scrypt, never returned by any API), `role` (`admin`), `active`, `last_login_at`, `created_at`, `updated_at` | `admin_users_username_key` (unique) |
| `admin_sessions` | `id`, `token_hash` (SHA-256 of the cookie token), `user_id`, `expires_at`, `last_seen_at`, `created_at` | `admin_sessions_token_hash_key` (unique), foreign key to `admin_users` with ON DELETE CASCADE, indexes on `user_id` and `expires_at` |

Applied migrations are recorded in `drizzle.__drizzle_migrations`.
