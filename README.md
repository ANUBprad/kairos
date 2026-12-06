# Kairos

Kairos is an evidence-first AI research workspace. Bring documents, web pages, transcripts, and connected sources into one workspace; ask questions grounded in the selected source; and turn research into useful learning artifacts.

## What Kairos does

- **Collect sources:** import PDFs, images, web pages, YouTube transcripts, Markdown/text, and supported connected sources.
- **Ask grounded questions:** retrieve evidence from an explicitly selected source and return cited answers.
- **Create learning artifacts:** generate summaries, reports, quizzes, flashcards, mind maps, takeaways, and podcasts.
- **Keep research organized:** manage workspaces, sources, conversations, and generated artifacts.
- **Use integrations:** connect supported source providers and configure the AI, storage, search, and retrieval services required by enabled features.

Feature availability depends on the providers and credentials configured in your environment. Kairos is currently a self-hosted application; this repository does not provide a hosted public service or bundled provider credentials.

## Product status

The current codebase includes account authentication, workspace ownership, provider integrations, and payment/credit-related code. The public repository should not be interpreted as proof that every external integration or deployment has been live-verified. OAuth, payment, and hosted deployment flows require environment-specific credentials and callback configuration.

## Technology

| Layer | Current implementation |
| --- | --- |
| Web application | Next.js, React, TypeScript |
| API | Node.js, Express, TypeScript |
| Database | PostgreSQL with Prisma |
| Authentication | Better Auth |
| Background processing | Durable-job outbox and optional Inngest integration |
| Retrieval | Pinecone with provider/model/dimension identity checks |
| AI providers | Configurable LLM and embedding providers |
| File/media storage | Cloudinary integration |
| Payments | Razorpay integration |
| UI | Tailwind CSS, Radix UI, Lucide |

## Architecture

```text
Browser
  |
  v
Next.js application
  | HTTP / streaming
  v
Express API -------- PostgreSQL (Prisma)
  |                      |
  +---- Authentication  +---- Users, workspaces, sources, artifacts
  +---- AI providers
  +---- Vector retrieval (Pinecone)
  +---- File/media storage
  +---- Durable jobs / optional Inngest workers
  +---- Integrations and payment routes
```

## Getting started

### Requirements

- Node.js 20 or later
- npm
- PostgreSQL, or Docker with Docker Compose
- Provider credentials for the features you intend to enable

### 1. Clone and install

```bash
git clone https://github.com/ANUBprad/kairos.git
cd kairos

npm install
npm install --prefix server
npm install --prefix client
```

### 2. Configure local environment

Create local environment files from the checked-in examples:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env.local
```

On Windows PowerShell, use `Copy-Item` instead of `cp` if your shell does not alias it as expected.

Set the required database URL, application URLs, authentication secret, and provider credentials in the appropriate local environment file. Use the variable names and descriptions in the example files as the source of truth. Never commit real credentials.

Do not put server secrets in variables prefixed with `NEXT_PUBLIC_`; those values are exposed to the browser.

### 3. Configure authentication

The current application uses Better Auth for email/password authentication and the configured Google/GitHub sign-in providers.

For local development, the sign-in OAuth applications must register these callback URLs:

- Google: `http://localhost:8081/api/auth/callback/google`
- GitHub: `http://localhost:8081/api/auth/callback/github`

For a deployed environment, use the exact callback origin derived from `BETTER_AUTH_URL`. Workspace integrations use separate provider applications and callback routes; do not reuse sign-in OAuth credentials for integration callbacks.

If a social provider is not configured, email/password authentication should remain independently available. OAuth callbacks and production session behavior must be tested with the real provider configuration before deployment.

### 4. Start PostgreSQL

Start the repository database service:

```bash
docker compose up -d
```

Ensure `DATABASE_URL` in `server/.env` points to the intended local database. Never run development or test commands against production data.

### 5. Apply migrations and generate Prisma Client

From the repository root:

```bash
npm run prisma:migrate --prefix server
npm run prisma:generate --prefix server
```

Use the checked-in migration history. Do not use `prisma db push` to bypass migrations or conceal schema drift.

### 6. Run Kairos

From the repository root:

```bash
npm run dev
```

The root development command starts the API, the Inngest development integration where configured, and the web client. Open [http://localhost:3000](http://localhost:3000). The API listens on [http://localhost:8081](http://localhost:8081) by default.

If you prefer separate terminals:

```bash
npm run dev --prefix server
npm run dev --prefix client
```

## AI and provider configuration

Provider defaults and required variables can change with the checked-in server configuration. Review `server/.env.example` and `server/src/config/env.ts` before choosing providers.

The application supports configurable chat/LLM and embedding providers. Local embeddings can be provided through Ollama; cloud alternatives require the corresponding provider credentials. If Pinecone is enabled, its index dimension and embedding model identity must match the vectors being written and queried.

Changing embedding provider, model, or dimensions requires a compatible Pinecone index and re-embedding/re-importing the affected sources. Kairos validates vector identity and should fail clearly rather than mixing incompatible embeddings.

Optional integrations may require their own keys, such as file storage, web extraction/search, audio generation, and connected-source OAuth. Configure only the providers needed for the features you plan to use.

## Source grounding and chat behavior

Chat and learning artifacts are designed to be grounded in one explicitly selected source. Requests carry a single source identifier; retrieval, prompt construction, citations, generation, retries, and recovery must preserve that binding. The application rejects legacy plural/multi-source scopes rather than silently selecting a source or searching the entire workspace.

The adaptive reasoning path routes simpler extraction and lookup questions to the fast model and more complex analysis/synthesis requests to the deeper model. Streaming is considered complete only after a normal provider stop. Provider failures, timeouts, malformed frames, and truncated streams must not persist partial assistant answers as complete responses.

Legacy conversations and artifacts created before source scoping remain viewable. Recovery is an explicit new-record flow and does not silently rebind historical evidence.

## Background jobs

Durable generation jobs are recorded in the database outbox and use bounded retries, leases, and recovery. Inngest is optional and must be configured with the appropriate event/signing credentials if hosted dispatch is required. Local fallback behavior is not a substitute for verifying worker durability in the intended deployment environment.

## Payments and account usage

The codebase currently contains Razorpay payment routes and account usage/credit logic. Payment checkout, webhook settlement, refunds, and subscriptions require the appropriate server-side test/live credentials and owner-controlled provider configuration. Do not use live payment credentials for local tests.

## Quality checks

Run the checks relevant to your change:

```bash
npm run typecheck --prefix server
npm run test:unit --prefix server
npm run test:integration --prefix server
npm run build --prefix server
npm run lint --prefix client
npm run build --prefix client
```

Integration tests require an isolated disposable PostgreSQL database through `TEST_DATABASE_URL`. Never point integration tests at a shared or production database. Live provider evaluations require real provider credentials and a dedicated test workspace/namespace; they are separate from the default unit suite.

## Repository documentation

The root README is the primary project overview and local setup guide.

- [Contributing](CONTRIBUTING.md) — local development, code quality, and contribution conventions.
- [Attribution](ATTRIBUTION.md) — third-party asset and licensing attribution.
- [Operations runbook](OPERATIONS_RUNBOOK.md) — operational procedures that remain applicable to a deployment.
- [Security remediation](SECURITY_REMEDIATION.md) — security decisions and remediation context.
- [Integration security](INTEGRATION_SECURITY.md) — integration and payment security details.
- [Source scoping and recovery](SOURCE_SCOPING_AND_RECOVERY.md) — source-binding, retrieval, streaming, and legacy recovery contract.

Historical phase reports and one-off staging/readiness evidence are not the primary product documentation. They should be retained only when they remain useful for audit or release history, preferably grouped under a dedicated `docs/archive/` directory rather than scattered across the repository root.

## Security

- Never commit `.env`, `.env.local`, provider keys, OAuth secrets, database credentials, private certificates, or user data.
- Keep backend secrets server-side.
- Use separate credentials and databases for local, staging, and production environments.
- Treat OAuth callback URLs and trusted origins as explicit deployment configuration.
- Run tests that mutate data only against disposable databases.
- Rotate any credential that has been accidentally exposed; deleting a committed secret does not invalidate its previous exposure.

## License

Review [LICENSING_REVIEW.md](LICENSING_REVIEW.md) before redistributing this repository. The upstream project history contains conflicting license declarations; do not assume a license grant that has not been resolved by the project owner.
