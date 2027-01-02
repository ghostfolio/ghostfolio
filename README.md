<div align="center">

[<img src="https://avatars.githubusercontent.com/u/82473144?s=200" width="100" alt="Ghostfolio logo">](https://ghostfol.io)

# Ghostfolio

**Open Source Wealth Management Software**

[**Ghostfol.io**](https://ghostfol.io) | [**Live Demo**](https://ghostfol.io/en/demo) | [**Ghostfolio Premium**](https://ghostfol.io/en/pricing) | [**FAQ**](https://ghostfol.io/en/faq) |
[**Blog**](https://ghostfol.io/en/blog) | [**LinkedIn**](https://www.linkedin.com/company/ghostfolio) | [**Slack**](https://join.slack.com/t/ghostfolio/shared_invite/zt-vsaan64h-F_I0fEo5M0P88lP9ibCxFg) | [**X**](https://x.com/ghostfolio_)

[![Shield: Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-Support-yellow?logo=buymeacoffee)](https://www.buymeacoffee.com/ghostfolio)
[![Shield: Contributions Welcome](https://img.shields.io/badge/Contributions-Welcome-limegreen.svg)](#contributing) [![Shield: Docker Pulls](https://img.shields.io/docker/pulls/ghostfolio/ghostfolio?label=Docker%20Pulls)](https://hub.docker.com/r/ghostfolio/ghostfolio)
[![Shield: License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-orange.svg)](https://www.gnu.org/licenses/agpl-3.0)

</div>

**Ghostfolio** is an open source wealth management software built with web technology. The application empowers busy people to keep track of stocks, ETFs or cryptocurrencies and make solid, data-driven investment decisions. The software is designed for personal use in continuous operation.

<div align="center">

[<img src="./apps/client/src/assets/images/video-preview.jpg" width="600" alt="Preview image of the Ghostfolio video trailer">](https://www.youtube.com/watch?v=yY6ObSQVJZk)

</div>

## Ghostfolio Premium

Our official **[Ghostfolio Premium](https://ghostfol.io/en/pricing)** cloud offering is the easiest way to get started. Due to the time it saves, this will be the best option for most people. Revenue is used to cover operational costs for the hosting infrastructure and professional data providers, and to fund ongoing development.

If you prefer to run Ghostfolio on your own infrastructure, please find further instructions in the [Self-hosting](#self-hosting) section.

## Why Ghostfolio?

Ghostfolio is for you if you are...

- 💼 trading stocks, ETFs or cryptocurrencies on multiple platforms
- 🏦 pursuing a buy & hold strategy
- 🎯 interested in getting insights of your portfolio composition
- 👻 valuing privacy and data ownership
- 🧘 into minimalism
- 🧺 caring about diversifying your financial resources
- 🆓 interested in financial independence
- 🙅 saying no to spreadsheets
- 😎 still reading this list

## Features

- ✅ Create, update and delete transactions
- ✅ Multi account management
- ✅ Portfolio performance: Return on Average Investment (ROAI) including dividends (total return) for `Today`, `WTD`, `MTD`, `YTD`, `1Y`, `5Y`, `Max`
- ✅ Various charts
- ✅ Fear & Greed Index (market mood) with historical chart
- ✅ Static analysis to identify potential risks in your portfolio
- ✅ Import and export transactions
- ✅ Model Context Protocol (MCP) server for AI clients (experimental)
- ✅ Dark Mode
- ✅ Zen Mode
- ✅ Progressive Web App (PWA) with a mobile-first design

<div align="center">

<img src="./apps/client/src/assets/images/screenshot.png" width="300" alt="Image of a phone showing the Ghostfolio app open">

</div>

## Technology Stack

Ghostfolio is a modern web application written in [TypeScript](https://www.typescriptlang.org) and organized as an [Nx](https://nx.dev) workspace.

### Backend

The backend is based on [NestJS](https://nestjs.com) using [PostgreSQL](https://www.postgresql.org) as a database together with [Prisma](https://www.prisma.io) and [Redis](https://redis.io) for caching.

### Frontend

The frontend is built with [Angular](https://angular.dev) and uses [Angular Material](https://material.angular.io) with utility classes from [Bootstrap](https://getbootstrap.com).

## Self-hosting

We provide official container images hosted on [Docker Hub](https://hub.docker.com/r/ghostfolio/ghostfolio) for `linux/amd64`, `linux/arm/v7` and `linux/arm64`.

Find answers to commonly asked questions about self-hosting Ghostfolio in our [Frequently Asked Questions (FAQ)](https://ghostfol.io/en/faq/self-hosting) section.

<div align="center">

[<img src="./apps/client/src/assets/images/button-buy-me-a-coffee.png" width="150" alt="Buy me a coffee button"/>](https://www.buymeacoffee.com/ghostfolio)

</div>

### Supported Environment Variables

| Name                                  | Type                  | Default Value         | Description                                                                                                                                                                                                                                                                         |
| ------------------------------------- | --------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ACCESS_TOKEN_SALT`                   | `string`              |                       | A random string used as salt for access tokens                                                                                                                                                                                                                                      |
| `API_KEY_COINGECKO_DEMO`              | `string` (optional)   |                       | The _CoinGecko_ Demo API key                                                                                                                                                                                                                                                        |
| `API_KEY_COINGECKO_PRO`               | `string` (optional)   |                       | The _CoinGecko_ Pro API key                                                                                                                                                                                                                                                         |
| `DATABASE_URL`                        | `string`              |                       | The database connection URL. If using a connection pooler, use the pooled connection URL here. e.g. `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@localhost:5432/${POSTGRES_DB}`                                                                                              |
| `DIRECT_URL`                          | `string` (optional)   |                       | The direct database connection URL used by the _Prisma CLI_ (e.g. for schema migrations) and seeding, bypassing any connection poolers (falls back to `DATABASE_URL`)                                                                                                               |
| `ENABLE_FEATURE_AUTH_TOKEN`           | `boolean` (optional)  | `true`                | Enables authentication via security token                                                                                                                                                                                                                                           |
| `ENABLE_FEATURE_FEAR_AND_GREED_INDEX` | `boolean` (optional)  | `false`               | Enables the enhanced _Fear & Greed Index_ (market mood) in the markets overview using [FearGreedFlow](https://feargreedflow.com/data)                                                                                                                                               |
| `ENABLE_FEATURE_MCP`                  | `boolean` (optional)  | `false`               | Enables the server of the _Model Context Protocol_ (MCP) at `/mcp` (experimental)                                                                                                                                                                                                   |
| `ENABLE_FEATURE_MCP_OAUTH`            | `boolean` (optional)  | `false`               | Enables _OAuth 2.1_ authorization for the server of the _Model Context Protocol_ (MCP) (experimental). Requires `ENABLE_FEATURE_MCP=true` and an HTTPS `ROOT_URL` (except `localhost` or `127.0.0.1`)                                                                               |
| `ENABLE_FEATURE_SECURITY_HEADERS`     | `boolean` (optional)  | `false`               | Enables HTTP security headers, e.g. `Content-Security-Policy` and `X-Frame-Options` (experimental). Other origins cannot embed pages (e.g. via `iframe`) or resources of Ghostfolio. `Strict-Transport-Security` is not set, because it requires HTTPS: set it in the reverse proxy |
| `HOST`                                | `string` (optional)   | `0.0.0.0`             | The host where the Ghostfolio application will run on                                                                                                                                                                                                                               |
| `JWT_SECRET_KEY`                      | `string`              |                       | A random string used for _JSON Web Tokens_ (JWT)                                                                                                                                                                                                                                    |
| `LOG_LEVELS`                          | `string[]` (optional) |                       | The logging levels for the Ghostfolio application, e.g. `["debug","error","log","warn"]`                                                                                                                                                                                            |
| `PORT`                                | `number` (optional)   | `3333`                | The port where the Ghostfolio application will run on                                                                                                                                                                                                                               |
| `POSTGRES_DB`                         | `string`              |                       | The name of the _PostgreSQL_ database                                                                                                                                                                                                                                               |
| `POSTGRES_PASSWORD`                   | `string`              |                       | The password of the _PostgreSQL_ database                                                                                                                                                                                                                                           |
| `POSTGRES_USER`                       | `string`              |                       | The user of the _PostgreSQL_ database                                                                                                                                                                                                                                               |
| `REDIS_DB`                            | `number` (optional)   | `0`                   | The database index of _Redis_                                                                                                                                                                                                                                                       |
| `REDIS_HOST`                          | `string`              |                       | The host where _Redis_ is running                                                                                                                                                                                                                                                   |
| `REDIS_PASSWORD`                      | `string`              |                       | The password of _Redis_                                                                                                                                                                                                                                                             |
| `REDIS_PORT`                          | `number`              |                       | The port where _Redis_ is running                                                                                                                                                                                                                                                   |
| `REDIS_TLS`                           | `boolean` (optional)  | `false`               | Enables TLS/SSL connection to _Redis_                                                                                                                                                                                                                                               |
| `REQUEST_TIMEOUT`                     | `number` (optional)   | `3000`                | The timeout of network requests to data providers in milliseconds                                                                                                                                                                                                                   |
| `ROOT_URL`                            | `string` (optional)   | `http://0.0.0.0:3333` | The root URL of the Ghostfolio application, used for generating callback URLs and external links. The endpoint of the _Model Context Protocol_ (MCP) accepts only requests to the host name of this URL.                                                                            |
| `TRUST_PROXY`                         | `string` (optional)   |                       | The [trust proxy](https://expressjs.com/en/guide/behind-proxies.html) setting of _Express.js_ to determine the client IP address for rate limiting, e.g. `1` if the Ghostfolio application runs behind a single reverse proxy                                                       |

#### OpenID Connect OIDC (experimental)

| Name                       | Type                  | Default Value                        | Description                                                                                          |
| -------------------------- | --------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `ENABLE_FEATURE_AUTH_OIDC` | `boolean` (optional)  | `false`                              | Enables authentication via _OpenID Connect_                                                          |
| `OIDC_AUTHORIZATION_URL`   | `string` (optional)   |                                      | Manual override for the OIDC authorization endpoint (falls back to the discovery from the issuer)    |
| `OIDC_CALLBACK_URL`        | `string` (optional)   | `${ROOT_URL}/api/auth/oidc/callback` | The OIDC callback URL. The sign-in works only if it starts on the host name of this URL              |
| `OIDC_CLIENT_ID`           | `string`              |                                      | The OIDC client ID                                                                                   |
| `OIDC_CLIENT_SECRET`       | `string`              |                                      | The OIDC client secret                                                                               |
| `OIDC_ISSUER`              | `string`              |                                      | The OIDC issuer URL, used to discover the OIDC configuration via `/.well-known/openid-configuration` |
| `OIDC_SCOPE`               | `string[]` (optional) | `["openid"]`                         | The OIDC scope to request, e.g. `["email","openid","profile"]`                                       |
| `OIDC_TOKEN_URL`           | `string` (optional)   |                                      | Manual override for the OIDC token endpoint (falls back to the discovery from the issuer)            |
| `OIDC_USER_INFO_URL`       | `string` (optional)   |                                      | Manual override for the OIDC user info endpoint (falls back to the discovery from the issuer)        |

#### Docker Secrets

Instead of setting a secret directly, you can set `<VAR>_FILE` to the path of a file which contains it (e.g. `DATABASE_URL_FILE=/run/secrets/database_url`). The Ghostfolio container reads the file on startup. This is supported for `ACCESS_TOKEN_SALT`, `API_KEY_*`, `DATABASE_URL`, `DIRECT_URL`, `GOOGLE_SECRET`, `JWT_SECRET_KEY`, `OIDC_CLIENT_SECRET` and `REDIS_PASSWORD`. `<VAR>` and `<VAR>_FILE` are exclusive, so remove `<VAR>` from your `.env` file when you set `<VAR>_FILE`. The file of `DATABASE_URL_FILE` must contain the full connection URL, not only the password.

The official _PostgreSQL_ image supports `POSTGRES_PASSWORD_FILE` out of the box. If you set `DATABASE_URL_FILE`, also set `POSTGRES_PASSWORD_FILE` for the `postgres` service and remove `POSTGRES_PASSWORD` from your `.env` file, because all services in `docker/docker-compose.yml` read this file. The official _Redis_ image does not support `_FILE`, so read the password from the secret in the `command` and the `healthcheck` of the `redis` service:

```yaml
services:
  ghostfolio:
    environment:
      REDIS_PASSWORD_FILE: /run/secrets/redis_password
    secrets:
      - redis_password

  redis:
    command:
      - /bin/sh
      - -c
      - p="$$(cat /run/secrets/redis_password)" && exec redis-server --requirepass "$${p:?redis_password secret is empty or unreadable}"
    healthcheck:
      test:
        [
          'CMD-SHELL',
          'redis-cli --pass "$$(cat /run/secrets/redis_password)" ping | grep PONG'
        ]
    secrets:
      - redis_password

secrets:
  redis_password:
    file: ./secrets/redis_password.txt
```

### Run with Docker Compose

#### Prerequisites

- Basic knowledge of Docker
- Installation of [Docker](https://www.docker.com/products/docker-desktop)
- Create a local copy of this Git repository (clone)
- Copy the file `.env.example` to `.env` and populate it with your data (`cp .env.example .env`)

#### a. Run environment

Run the following command to start the Docker images from [Docker Hub](https://hub.docker.com/r/ghostfolio/ghostfolio):

```bash
docker compose -f docker/docker-compose.yml up -d
```

#### b. Build and run environment

Run the following commands to build and start the Docker images:

```bash
docker compose -f docker/docker-compose.build.yml build
docker compose -f docker/docker-compose.build.yml up -d
```

#### Setup

1. Open http://localhost:3333 in your browser
1. Create a new user via _Get Started_ (this first user will get the role `ADMIN`)

#### Upgrade Version

1. Update the _Ghostfolio_ Docker image
   - Increase the version of the `ghostfolio/ghostfolio` Docker image in `docker/docker-compose.yml`
   - Run the following command if `ghostfolio:latest` is set:
     ```bash
     docker compose -f docker/docker-compose.yml pull
     ```

1. Run the following command to start the new Docker image:
   ```bash
   docker compose -f docker/docker-compose.yml up -d
   ```
   The container will automatically apply any required database schema migrations during startup.

### Home Server Systems (Community)

Ghostfolio is available for various home server systems, including [CasaOS](https://github.com/bigbeartechworld/big-bear-casaos), [Easypanel](https://easypanel.io/templates/ghostfolio), [Home Assistant](https://github.com/lildude/ha-addon-ghostfolio), [Runtipi](https://www.runtipi.io/docs/apps-available), [TrueCharts](https://truecharts.org/charts/stable/ghostfolio), [Umbrel](https://apps.umbrel.com/app/ghostfolio), and [Unraid](https://unraid.net/community/apps?q=ghostfolio).

## Development

For detailed information on the environment setup and development process, please refer to [DEVELOPMENT.md](./DEVELOPMENT.md).

## Public API

### Authorization: Bearer Token

Set the header for each request as follows:

```
"Authorization": "Bearer eyJh..."
```

You can get the _Bearer Token_ via `POST http://localhost:3333/api/v1/auth/anonymous` (Body: `{ "accessToken": "<INSERT_SECURITY_TOKEN_OF_ACCOUNT>" }`)

### Health Check (experimental)

The endpoint checks the connection to the database and to _Redis_. It is suitable as the readiness probe of an orchestrator (e.g. `readinessProbe` in _Kubernetes_) and as the `healthcheck` in _Docker Compose_. The check of _Redis_ can take up to 5 seconds. Thus, set the timeout of the probe to at least 5 seconds (e.g. `timeoutSeconds: 5` in _Kubernetes_).

#### Request

`GET http://localhost:3333/api/v1/health`

**Info:** No Bearer Token is required for health check

#### Response

##### Success

`200 OK`

```
{
  "status": "OK"
}
```

### Liveness Probe (experimental)

The endpoint answers without a check of the database or _Redis_. It is suitable as the liveness probe of an orchestrator (e.g. `livenessProbe` in _Kubernetes_), so that an outage of a dependency after the start does not restart the container. The database migrations run before the server starts. Thus, also use the endpoint as the startup probe (e.g. `startupProbe` in _Kubernetes_), so that a long migration does not restart the container.

#### Request

`GET http://localhost:3333/api/v1/health/liveness`

**Info:** No Bearer Token is required for liveness probe

#### Response

##### Success

`200 OK`

```
{
  "status": "OK"
}
```

### Import Portfolio Data

#### Prerequisites

[Bearer Token](#authorization-bearer-token) for authorization

#### Request

`POST http://localhost:3333/api/v1/import`

#### Body

```
{
  "activities": [
    {
      "currency": "USD",
      "dataSource": "YAHOO",
      "date": "2021-09-15T00:00:00.000Z",
      "fee": 19,
      "quantity": 5,
      "symbol": "MSFT",
      "type": "BUY",
      "unitPrice": 298.58
    }
  ]
}
```

| Field        | Type                | Description                                                         |
| ------------ | ------------------- | ------------------------------------------------------------------- |
| `accountId`  | `string` (optional) | Id of the account                                                   |
| `comment`    | `string` (optional) | Comment of the activity                                             |
| `currency`   | `string`            | `CHF` \| `EUR` \| `USD` etc.                                        |
| `dataSource` | `string`            | `COINGECKO` \| `GHOSTFOLIO` [^1] \| `MANUAL` \| `YAHOO`             |
| `date`       | `string`            | Date in the format `ISO-8601`                                       |
| `fee`        | `number`            | Fee of the activity                                                 |
| `quantity`   | `number`            | Quantity of the activity                                            |
| `symbol`     | `string`            | Symbol of the activity (suitable for `dataSource`)                  |
| `type`       | `string`            | `BUY` \| `DIVIDEND` \| `FEE` \| `INTEREST` \| `LIABILITY` \| `SELL` |
| `unitPrice`  | `number`            | Price per unit of the activity                                      |

#### Response

##### Success

`201 Created`

##### Error

`400 Bad Request`

```
{
  "error": "Bad Request",
  "message": [
    "activities.1 is a duplicate activity"
  ]
}
```

### Export Portfolio Data

#### Prerequisites

[Bearer Token](#authorization-bearer-token) for authorization

#### Request

`GET http://localhost:3333/api/v1/export`

#### Response

##### Success

`200 OK`

### Portfolio (experimental)

#### Prerequisites

Grant access of type _Public_ in the _Access_ tab of _My Ghostfolio_.

#### Request

`GET http://localhost:3333/api/v1/public/<INSERT_ACCESS_ID>/portfolio`

**Info:** No Bearer Token is required for authorization

#### Response

##### Success

```
{
  "performance": {
    "1d": {
      "relativeChange": 0 // normalized from -1 to 1
    };
    "ytd": {
      "relativeChange": 0 // normalized from -1 to 1
    },
    "max": {
      "relativeChange": 0 // normalized from -1 to 1
    }
  }
}
```

### Update Asset Profile Data (experimental)

#### Prerequisites

[Bearer Token](#authorization-bearer-token) for authorization with admin role

#### Request

`PATCH http://localhost:3333/api/v1/asset-profiles/<INSERT_DATA_SOURCE>/<INSERT_SYMBOL>`

#### Body

```
{
  "countries": [
    {
      "code": "US",
      "weight": 1
    }
  ],
  "sectors": [
    {
      "name": "Technology",
      "weight": 1
    }
  ]
}
```

| Field                    | Type                 | Description                                                                                                                                                |
| ------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assetClass`             | `string` (optional)  | `ALTERNATIVE_INVESTMENT` \| `COMMODITY` \| `EQUITY` \| `FIXED_INCOME` \| `LIQUIDITY` \| `REAL_ESTATE`                                                      |
| `assetSubClass`          | `string` (optional)  | `BOND` \| `CASH` \| `COLLECTIBLE` \| `COMMODITY` \| `CRYPTOCURRENCY` \| `ETF` \| `LOAN` \| `MUTUALFUND` \| `PRECIOUS_METAL` \| `PRIVATE_EQUITY` \| `STOCK` |
| `comment`                | `string` (optional)  | Comment of the asset profile (up to `2000` characters)                                                                                                     |
| `countries`              | `array` (optional)   | Countries with `code` (`ISO 3166-1 alpha-2`) and `weight` (`0` to `1`)                                                                                     |
| `currency`               | `string` (optional)  | `CHF` \| `EUR` \| `USD` etc.                                                                                                                               |
| `dataGatheringFrequency` | `string` (optional)  | `DAILY` \| `HOURLY`                                                                                                                                        |
| `dataSource`             | `string` (optional)  | New data source of the asset profile (see below)                                                                                                           |
| `holdings`               | `array` (optional)   | Holdings with `name` and `weight` or `allocationInPercentage` (`0` to `1`)                                                                                 |
| `isActive`               | `boolean` (optional) | Data gathering of the asset profile                                                                                                                        |
| `name`                   | `string` (optional)  | Name of the asset profile                                                                                                                                  |
| `scraperConfiguration`   | `object` (optional)  | Scraper configuration with `selector` and `url` (data source `MANUAL`)                                                                                     |
| `sectors`                | `array` (optional)   | Sectors with `name` and `weight` (`0` to `1`)                                                                                                              |
| `symbol`                 | `string` (optional)  | New symbol of the asset profile (see below)                                                                                                                |
| `symbolMapping`          | `object` (optional)  | Symbol of the asset profile for each data provider                                                                                                         |
| `url`                    | `string` (optional)  | Website of the asset profile (`http` or `https`)                                                                                                           |

To change the identifier of the asset profile, send `dataSource` and `symbol` together and no other field. To convert the asset profile to the data source `MANUAL`, send only `dataSource` with the value `MANUAL`. In this case, a new symbol is generated if the asset profile uses a different data source.

#### Response

##### Success

`200 OK`

##### Error

`400 Bad Request`

```
{
  "error": "Bad Request",
  "message": [
    "countries.0.weight must not be greater than 1"
  ]
}
```

`404 Not Found`

```
{
  "error": "Not Found",
  "message": "Could not find the asset profile for MSFT (YAHOO)"
}
```

`409 Conflict`

```
{
  "error": "Conflict",
  "message": "An asset profile for MSFT (YAHOO) exists already"
}
```

## Model Context Protocol (experimental)

The _Model Context Protocol_ (MCP) server lets an AI client read your portfolio and your scratchpad, import activities into your portfolio and update the cash balances of your accounts.

### Prerequisites

- Set `ENABLE_FEATURE_MCP` to `true`
- Set `ROOT_URL` to the public URL of your instance. The clients must use the host name of this URL: the endpoint accepts only requests to this host name, and a request from a browser page only with this host name as origin. If a reverse proxy is in front of your instance, it must send the original `Host` header.
- Enable _Experimental Features_ in _My Ghostfolio_ under _Settings_
- Choose an authorization method:
  - **OAuth 2.1:** Set `ENABLE_FEATURE_MCP_OAUTH` to `true`. `ROOT_URL` must use `https://` (except for local development on `http://localhost` or `http://127.0.0.1`).
  - **Static token:** Grant an access of the type _MCP_ in _My Ghostfolio_ under _Access_ and copy its token.

An _MCP_ access with the _Restricted view_ permission reads the portfolio without the monetary values. Grant the _View_ permission to let the client also read the monetary values and your scratchpad. Grant the _Restricted view and manage_ or the _View and manage_ permission to let the client also import activities and update the cash balances of your accounts.

### Connect a client

#### With OAuth 2.1

Point an OAuth-capable MCP client (such as _Claude_, _Cursor_, _MCP Inspector_, or _VS Code_) to `<INSERT_ROOT_URL>/mcp`. The client discovers the authorization server automatically, opens Ghostfolio’s consent screen in your browser to choose the permission level and expiration date, and creates an entry in _My Ghostfolio_ under _Access_ where you can edit or revoke it at any time.

#### With a static token

Point the client to the endpoint below and set the MCP access token as the _Bearer Token_.

```
POST <INSERT_ROOT_URL>/mcp
"Authorization": "Bearer <INSERT_MCP_ACCESS_TOKEN>"
```

## Community Projects

Discover a variety of community projects for Ghostfolio: https://github.com/topics/ghostfolio

Are you building your own project? Add the `ghostfolio` topic to your _GitHub_ repository to get listed as well. [Learn more →](https://docs.github.com/en/articles/classifying-your-repository-with-topics)

## Contributing

Ghostfolio is **100% free** and **open source**. We support an active and healthy community and welcome contributions from everyone, including you.

Not sure what to work on? We have [some ideas](https://github.com/ghostfolio/ghostfolio/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22%20no%3Aassignee), even for [newcomers](https://github.com/ghostfolio/ghostfolio/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22%20no%3Aassignee). Please join the Ghostfolio [Slack](https://join.slack.com/t/ghostfolio/shared_invite/zt-vsaan64h-F_I0fEo5M0P88lP9ibCxFg) channel or post to [@ghostfolio\_](https://x.com/ghostfolio_) on _X_. We would love to hear from you.

## Sponsors

If you like to support this project, get [**Ghostfolio Premium**](https://ghostfol.io/en/pricing), become a [**Sponsor**](https://github.com/sponsors/ghostfolio) or [**Buy me a coffee**](https://www.buymeacoffee.com/ghostfolio).

<br />

<div align="center">
  <a href="https://www.testmuai.com?utm_medium=sponsor&utm_source=ghostfolio" target="_blank" title="TestMu AI - AI Powered Testing Tool">
    <img alt="TestMu AI Logo" height="45" src="https://assets.testmuai.com/resources/images/logos/logo.svg" />
  </a>
</div>

## License

© 2021 - 2026 [Ghostfolio](https://ghostfol.io)

Licensed under the [AGPLv3 License](https://www.gnu.org/licenses/agpl-3.0.html).

[^1]: Available with [**Ghostfolio Premium**](https://ghostfol.io/en/pricing).
