# FormFlow Test Report

**Project:** FormFlow
**Work Package:** Group 3 – Dockerization and Image Registry
**Repository:** https://github.com/Group3techcrush/form-flow-project
**Branch:** `main`
**Report date:** 2026-12-09
**Latest verified commit:** `0e1c3f8979f03ce9dce3e13868aa684e66c827f2`

---

## 1. Executive Summary

This report documents the testing and verification performed on the FormFlow application, including frontend and backend functionality, Docker image builds, Docker Compose integration, PostgreSQL connectivity, database persistence, GitHub Actions CI, and published container images.

The application uses a three-tier architecture:

1. **Frontend:** Web application served through Nginx.
2. **Backend:** Node.js and Express API.
3. **Database:** PostgreSQL.

The original MongoDB implementation was replaced with PostgreSQL. The PostgreSQL implementation was subsequently tested through the application, including database migrations, user accounts, form submissions and persistence.

### Overall test summary

| Test area | Result |
|---|---|
| Backend automated tests | 262 tests passed |
| Backend line coverage | 98.05% |
| Frontend automated tests | 286 tests passed |
| Frontend line coverage | 91.59% |
| Frontend accessibility checks | Automated axe checks passed |
| Backend and frontend linting | Passed |
| Dependency security audits | Passed |
| Docker image builds | Passed |
| Docker Compose integration | Passed |
| PostgreSQL integration | Passed |
| GitHub Actions CI | Passed |
| GHCR image publishing | Passed |
| Published-image deployment test | Passed |
| End-to-end form submission | Passed |
| Database persistence after application-container recreation | Passed |

The published-image integration test confirmed that the frontend and backend images retrieved from GitHub Container Registry could run together with PostgreSQL in a separate Docker Compose environment.

---

## 2. Test Environment

Testing was performed on the development machine using Docker Desktop, Docker Compose, Git Bash and a web browser.

### 2.1 Development environment

| Component | Configuration |
|---|---|
| Operating system | Windows |
| Terminal | Git Bash |
| Container platform | Docker Desktop |
| Container orchestration | Docker Compose |
| Compose version | v5.5.1 |
| Source control | Git and GitHub |
| Container registry | GitHub Container Registry (GHCR) |
| Frontend server | Nginx |
| Backend runtime | Node.js |
| Backend framework | Express |
| Database | PostgreSQL 18.7 |
| Browser testing | Chrome |

### 2.2 Application services

The production Compose configuration defines the following services:

| Service | Purpose |
|---|---|
| `frontend` | Serves the web application and proxies API requests |
| `backend` | Handles application requests and business logic |
| `postgres` | Stores application data |
| `migrate` | Applies database schema migrations |

### 2.3 Container networking

The application uses separate Docker networks to control service communication.

- The frontend communicates with the backend through the internal application network.
- The backend communicates with PostgreSQL through the database network.
- PostgreSQL is not directly exposed to the public web interface.
- The frontend is the externally accessible application entry point.

A named Docker volume is used for PostgreSQL data persistence.

---

## 3. Backend Testing

The backend was tested to verify API functionality, database operations, validation, error handling, security controls and application health.

### 3.1 Automated tests

The backend test suite completed with:

| Metric | Result |
|---|---:|
| Tests passed | 262 |
| Line coverage | 98.05% |
| Test status | Passed |

The backend integration tests use a real PostgreSQL instance.

### 3.2 Backend functionality verified

The following areas were covered by the backend test suite:

- API health and version endpoints.
- Request validation and error handling.
- Form submission processing.
- PostgreSQL database operations.
- Database connection failure handling.
- User registration and authentication.
- Session handling.
- Admin authentication and session management.
- Submission retrieval and management.
- Input validation and security-related checks.
- Database migration consistency.

### 3.3 Health and failure handling

The backend health endpoints were tested to verify application availability and database connectivity.

The tests covered:

- Successful health responses when the database is available.
- Degraded health responses when database connectivity fails.
- Recovery after the database becomes available again.
- Application behaviour when dependencies are unavailable.

**Result:** Backend automated tests passed.

---

## 4. Frontend Testing

The frontend was tested to verify the user interface, form behaviour, validation, accessibility and API integration.

### 4.1 Automated tests

| Metric | Result |
|---|---:|
| Tests passed | 286 |
| Line coverage | 91.59% |
| Accessibility checks | Passed |

### 4.2 Frontend functionality verified

Testing covered:

- Landing page rendering.
- Form fields and submission behaviour.
- Required-field validation.
- Email format validation.
- Message length validation.
- Loading and submission states.
- Successful submission feedback.
- Error messages.
- Backend communication through relative API paths.
- Responsive layouts.
- Keyboard accessibility.
- Accessibility attributes and screen-reader status announcements.

Automated axe accessibility checks were included in the frontend test suite.

### 4.3 Responsive interface

The application interface was tested at desktop and mobile viewport sizes.

The application supports responsive layouts, including smaller mobile screens.

**Result:** Frontend automated tests and build checks passed.

---

## 5. Docker and Application Integration Testing

The frontend, backend and database were integrated using Dockerfiles and Docker Compose.

### 5.1 Image build verification

The frontend and backend Docker images were built successfully.

The images were inspected to verify their configuration and architecture.

Both application components were also tested using ARM64 image builds.

The ARM64 tests were performed through emulation on the development machine; they were not tests on a physical ARM64 host.

### 5.2 Docker Compose service verification

The production Compose configuration was tested to verify:

- Service startup and dependencies.
- Frontend-to-backend communication.
- Backend-to-PostgreSQL communication.
- Database health checks.
- Application health checks.
- Migration service execution.
- Persistent database storage.
- Service networking.

The migration service completed successfully, and the application services reached their expected health states.

### 5.3 Application accessibility

The application was accessed through the frontend container.

The frontend successfully served the web application and forwarded API requests to the backend.

### 5.4 Persistence testing

The application was tested to verify that submitted records remained available after application containers were recreated.

The PostgreSQL data volume was retained during these tests.

**Result:** Docker image builds, service integration and application-container persistence checks passed.

---

## 6. PostgreSQL Integration and Database Testing

The application database was changed from MongoDB to PostgreSQL.

The PostgreSQL implementation was integrated into the backend and Docker Compose configuration.

### 6.1 Database configuration

The PostgreSQL service uses environment-based configuration and a named persistent volume.

Database access is separated into roles:

- The PostgreSQL superuser is reserved for bootstrap and maintenance.
- `formflow_app` is used by the application API.
- `formflow_migrate` is used for database migrations.

The backend communicates with PostgreSQL through the internal Docker network.

### 6.2 Database migrations

The migration system was tested to verify that:

- Migration files are recognised.
- The migration journal and schema remain consistent.
- Migrations execute successfully.
- The migration service completes successfully.
- The application can access the resulting database schema.

The migration service is configured to run before the backend depends on the updated schema.

### 6.3 Database tables

The PostgreSQL database was inspected to confirm the presence of the application tables.

The verified tables included:

- `admin_sessions`
- `admin_users`
- `submissions`
- `user_events`
- `user_sessions`
- `users`

The `submissions` table was inspected to confirm its columns, constraints and relationship to registered users.

### 6.4 Database security

The database configuration was tested to confirm separation between application and migration privileges.

The application database role is restricted to the permissions required by the API rather than owning the database schema.

### 6.5 MongoDB migration

MongoDB was the original database implementation.

The application was subsequently migrated to PostgreSQL. The previous MongoDB data volume was deliberately retained on the development machine after migration rather than being deleted during testing.

**Result:** PostgreSQL integration, migration execution and database structure verification passed.

---

## 7. User Accounts and Dashboard Testing

The user account functionality was tested after the PostgreSQL integration.

### 7.1 User account functionality

Testing covered:

- User registration.
- User sign-in.
- Session handling.
- Authenticated form submission.
- User dashboard access.
- User preferences.
- Account-related operations.

### 7.2 Form submission and user association

A registered user was able to submit a message through the application.

The application confirmed successful submission and displayed the submitted message in the user's dashboard.

The database was inspected to verify that submissions were stored and associated with the appropriate registered user where applicable.

### 7.3 Admin console

The admin console was also tested.

Its functionality includes:

- Admin authentication.
- Dashboard statistics.
- Message listing and search.
- Message status and read information.
- User management.
- Filtering and CSV export.

The admin console and user dashboard were checked in Chrome at desktop and mobile viewport sizes.

**Result:** User account, dashboard and admin functionality checks passed within the tested environment.

---

## 8. Known Issues and Limitations

The following limitations remain relevant to the application and its deployment.

1. Rate limiting is maintained in memory per backend instance. A shared store will be required before running multiple backend replicas.
2. TLS, HTTPS certificates and HSTS are not configured in the application stack. These belong at the deployment edge.
3. If another reverse proxy is placed in front of the frontend container, the `TRUST_PROXY` configuration must reflect the proxy arrangement.
4. Admin search currently uses PostgreSQL `ILIKE` matching. A `pg_trgm` index may be required if the dataset grows substantially.
5. `actionlint` was not available on the development machine. The GitHub Actions workflow was subsequently executed successfully on GitHub.
6. PostgreSQL creates database roles when the data volume is first initialised. Changing credentials later requires the documented runbook procedure.
7. Admin sign-in rate limiting is also in memory and resets when the backend restarts.
8. Admin accounts can be disabled, but the command-line management functionality does not provide account deletion.
9. The admin console was tested in Chrome on Linux at desktop and mobile viewport sizes. Real-device testing and testing in Safari and Firefox remain outstanding.
10. The previous MongoDB volume, `formflow_mongo_data`, remains on the development machine intentionally after migration. It should not be removed until the retained data is no longer required.
11. User accounts do not yet have email-based password recovery or email verification because a mail service has not been integrated.
12. Older anonymous messages are not automatically linked to registered accounts.
13. Unknown application paths currently return the application-level Page Not Found interface.
14. Automated accessibility checks passed, but a separate manual screen-reader test has not been completed.
15. Before deploying the user-account release to a server containing real data, a PostgreSQL backup should be taken before applying outstanding migrations.

### 8.1 GitHub Actions validation

Although `actionlint` was unavailable locally, the workflow was subsequently executed on GitHub.

The successful workflow included:

- Backend checks.
- Frontend checks.
- Docker Compose smoke testing.
- Frontend image publishing.
- Backend image publishing.
- Multi-platform image verification.

The results are documented in Section 12.

---

## 9. Security and Configuration Verification

The application configuration was reviewed to reduce unnecessary exposure of services and credentials.

The following areas were verified:

- Environment variables are used for database credentials.
- Real `.env` files are excluded from source control.
- `.env.example` contains placeholder configuration.
- PostgreSQL is not published as a public application port in the production Compose configuration.
- Backend and database services communicate over Docker networks.
- Application containers use the configured service dependencies and health checks.
- Published images contain application release metadata.
- GitHub Actions uses the repository's GitHub token for GHCR authentication and image publishing.

Sensitive credentials were not included in the test report.

---

## 10. GitHub Actions CI and Image Publishing Preparation

The GitHub Actions workflow was configured to automate application validation and container image publishing.

The workflow includes:

1. Backend dependency installation.
2. Backend linting and automated tests.
3. Database migration consistency checks.
4. Backend dependency security audit.
5. Frontend dependency installation.
6. Frontend linting and automated tests.
7. Frontend accessibility checks.
8. Frontend production build.
9. Frontend dependency security audit.
10. Docker Compose smoke testing.
11. Container image builds.
12. Image publishing to GitHub Container Registry.
13. Multi-platform manifest verification.

The workflow supports builds for:

- `linux/amd64`
- `linux/arm64`

The deployment job remains a disabled placeholder for Group 4.

**Result:** The GitHub Actions workflow executed successfully on GitHub. Detailed results are recorded in Section 12.

---

## 11. Test Evidence and Verification Checklist

The following evidence should be retained with the project documentation and handover materials.

| # | Evidence | Verification |
|---|---|---|
| 1 | Frontend image build | Successful Docker build output |
| 2 | Backend image build | Successful Docker build output |
| 3 | ARM64 frontend image | Image architecture inspection and runtime check |
| 4 | ARM64 backend image | Image architecture inspection and runtime check |
| 5 | Docker Compose services | Service status and health checks |
| 6 | Application accessibility | Browser showing the running application |
| 7 | Successful form submission | Browser confirmation message |
| 8 | PostgreSQL record | SQL query showing stored submission |
| 9 | Persistence verification | Record remains after application-container recreation |
| 10 | GitHub Actions CI | Successful GitHub Actions workflow |
| 11 | GHCR packages | Frontend and backend package pages |
| 12 | Published image pull | Successful Docker pull output |
| 13 | Published-image deployment | Separate Compose project status |
| 14 | API health | Successful `/api/health` response |
| 15 | Application version | Successful `/api/version` response |
| 16 | Published application submission | Browser confirmation from the GHCR deployment |
| 17 | Published database record | SQL query against the GHCR test database |
| 18 | Persistence after recreation | Same record remains after frontend/backend recreation |

Screenshots should be captured and stored in the project evidence folder where they have not already been captured.

---

## 12. GitHub Actions, GHCR Publishing and Published-Image Integration Test (2026-12-09)

This section documents the final verification performed using the published frontend and backend images.

**Code under test:** `0e1c3f8979f03ce9dce3e13868aa684e66c827f2`

**Branch:** `main`

**Published image tag:** `sha-0e1c3f8`

### 12.1 GitHub Actions CI and image publishing

GitHub Actions workflow run #9 completed successfully for the latest verified commit.

The following jobs completed successfully:

| Check | Result |
|---|---|
| Backend CI checks | Passed |
| Frontend CI checks | Passed |
| Docker Compose smoke test | Passed |
| Frontend GHCR image publishing | Passed |
| Backend GHCR image publishing | Passed |
| Multi-platform image build and publishing | Passed |

Both frontend and backend images were published to GitHub Container Registry.

The published images were tagged with the commit-specific tag:

`sha-0e1c3f8`

The workflow also verified that the published image manifests support both `linux/amd64` and `linux/arm64`.

### 12.2 Pulling the published images

Both published images were successfully authenticated, pulled and inspected on the development machine.

The images tested were:

- `ghcr.io/group3techcrush/formflow-frontend:sha-0e1c3f8`
- `ghcr.io/group3techcrush/formflow-backend:sha-0e1c3f8`

The local image inspection reported `linux/amd64`, matching the development machine's native architecture.

The registry workflow independently verified the multi-platform manifests.

| Check | Result |
|---|---|
| GHCR authentication | Passed |
| Frontend image pull | Passed |
| Backend image pull | Passed |
| Local image inspection | Passed |
| Published image tag verification | Passed |

### 12.3 Separate Docker Compose deployment

A separate Compose project named `formflow-ghcr-test` was created to test the published images independently of the existing development stack.

The production Compose file was used with the `--no-build` option so that the test would use the published images rather than rebuilding the application locally.

The test environment used:

- Published frontend image.
- Published backend image.
- PostgreSQL 18.7.
- A separate PostgreSQL persistent volume.
- Separate Docker networks.
- Host port `8088`.

The original development stack remained running independently.

The separate environment started successfully.

| Service | Observed result |
|---|---|
| PostgreSQL | Healthy |
| Backend | Healthy |
| Migration service | Exited successfully (0) |
| Frontend | Started successfully |

This confirmed that the published frontend and backend images could be used to start an independent application environment.

### 12.4 HTTP and application version verification

The application was accessed at:

`http://localhost:8088`

The following HTTP checks were performed:

| Endpoint | Expected result | Observed result |
|---|---|---|
| `GET /` | HTTP 200 | HTTP 200 OK |
| `GET /healthz` | HTTP 200 | HTTP 200 OK, body `ok` |
| `GET /api/health` | HTTP 200 with database available | HTTP 200 OK, database reported `up` |
| `GET /api/version` | Application build metadata | HTTP 200 OK |

The version endpoint returned:

- **Version:** `1.0.0-main.0e1c3f8`
- **Commit:** `0e1c3f8979f03ce9dce3e13868aa684e66c827f2`
- **Build time:** `2026-12-08T18:02:31Z`
- **Environment:** `production`

This confirmed that the running application reported the expected published commit.

### 12.5 End-to-end form submission

A browser test was performed against the published application running on port `8088`.

The test involved:

1. Opening the published application.
2. Registering and signing in with a test account.
3. Submitting a test message through the form.
4. Verifying the application's success messages.

The application displayed the following confirmations:

- "Your message was sent and added to your dashboard."
- "Thank you! Your message has been sent. We will get back to you soon."

The test confirmed that the published frontend could communicate with the published backend and process an authenticated form submission.

### 12.6 PostgreSQL database verification

The PostgreSQL database belonging to the separate GHCR test environment was inspected directly.

The `submissions` table was queried, and the submitted test record was found.

The database inspection confirmed:

- The record was stored successfully.
- The record had a generated UUID.
- The creation timestamp was present.
- The record was associated with the registered user.
- The expected submission table structure and constraints were present.

This confirmed that the published backend successfully wrote the submitted data to PostgreSQL.

### 12.7 Persistence after application-container recreation

The frontend and backend containers were recreated without rebuilding the published images.

The command used was:

`docker compose -p formflow-ghcr-test -f docker-compose.yml up -d --no-build --force-recreate frontend backend`

After recreation:

- PostgreSQL remained healthy.
- The backend returned to a healthy state.
- The frontend started successfully.
- The migration service remained completed.
- The PostgreSQL container and persistent volume were not recreated or removed.

The submissions query was repeated after the application containers had been recreated.

The previously verified submission record was still present in PostgreSQL.

**Result:** The published application successfully stored a submission, and the record remained available after the frontend and backend containers were recreated.

This test verified application-container persistence. It did not involve deleting or recreating the PostgreSQL data volume.

### 12.8 Overall published-image integration result

The published-image integration test passed.

The test verified:

- Successful retrieval of published GHCR images.
- Independent Docker Compose deployment using published images.
- PostgreSQL connectivity.
- Successful application health checks.
- Correct application version and commit metadata.
- Successful authenticated form submission.
- Database storage of the submitted record.
- Persistence of the record after application-container recreation.

This provides a tested container deployment baseline for Group 4.

---

## 13. Final Test Conclusion

The FormFlow application has successfully completed the documented frontend, backend, database, Docker integration and published-image verification activities.

The automated test suites passed with:

- **Backend:** 262 tests and 98.05% line coverage.
- **Frontend:** 286 tests and 91.59% line coverage.

The GitHub Actions workflow also completed successfully, and both application images were published to GitHub Container Registry.

The published images were independently pulled and deployed through a separate Docker Compose project. The running application passed its health checks, accepted a test form submission and stored the resulting record in PostgreSQL.

The record remained available after the frontend and backend containers were recreated.

### Handover status

The Group 3 container integration and published-image verification work is complete.

The following responsibilities remain outside the completed Group 3 deployment verification:

1. Group 4 cloud VM provisioning and production deployment.
2. Group 4 implementation and activation of the production deployment stage in GitHub Actions.
3. Confirmation of the agreed image registry with the project lead, since the current workflow publishes to GHCR while the original assignment specified Docker Hub.
4. Completion and packaging of any outstanding screenshot evidence.
5. Group 5 independent testing and final project review.

**Final result:** The FormFlow application has a tested Docker Compose deployment baseline, successful automated CI, published container images and verified PostgreSQL persistence. It is ready for the next deployment and handover stage.