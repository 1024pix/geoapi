# Pix GeoAPI

Tiny API service that returns the country of the caller, from their IP address.

It is used by the Pix websites: their nginx forwards requests to `/me` to know which country a visitor comes from.

## API

### `GET /me`

Responds with the [ISO 3166-1 alpha-2](https://en.wikipedia.org/wiki/ISO_3166-1_alpha-2) code of the country of the
caller:

```sh
$ curl https://<host>/me
{"country":"FR"}
```

When the country is unknown (private or invalid IP address, or address missing from the database), the response is an
empty object, still with a `200` status:

```sh
$ curl http://localhost:8080/me
{}
```

- The IP address of the caller is the first one in the `X-Forwarded-For` header, or the address of the connection when
  the header is absent.
- `HEAD /me` is supported. Any other path or method responds with `404`.
- CORS is not enabled: the service is meant to be called through a reverse proxy, not directly from a browser.
- The IP address is personal data and is never logged. Each request logs the country only.

## Getting started

You need Node.js 26 (see `.nvmrc`) and a [MaxMind](https://www.maxmind.com) account with a license key
(Account > Manage License Keys), to download the geolocation database.

```sh
$ git clone git@github.com:1024pix/geoapi.git
$ cd geoapi
$ npm ci

# configure the MaxMind credentials
$ cp sample.env .env

# download the geolocation database into data/
$ npm run build

# start the server on http://localhost:8080
$ npm start
```

To check that it works, give it an IP address through the `X-Forwarded-For` header:

```sh
$ curl -H 'X-Forwarded-For: 80.67.169.12' http://localhost:8080/me
{"country":"FR"}
```

### Commands

| Command            | Description                                                     |
| ------------------ | --------------------------------------------------------------- |
| `npm run build`    | Downloads the geolocation database. Needs MaxMind credentials.  |
| `npm start`        | Starts the server. Needs the database.                          |
| `npm test`         | Runs the tests. Needs neither the database nor the credentials. |
| `npm run lint`     | Runs ESLint, checks the formatting and checks the types.        |
| `npm run lint:fix` | Fixes what ESLint and Prettier can fix.                         |

To run a single test file or test case:

```sh
$ npx mocha tests/unit/client-ip_test.ts
$ npx mocha --grep 'several proxies'
```

### Configuration

The application is configured with environment variables. Locally, `npm run build` and `npm start` read them from the
`.env` file when it exists. `sample.env` lists them.

| Variable               | Default  | Description                                            |
| ---------------------- | -------- | ------------------------------------------------------ |
| `MAX_MIND_ACCOUNT_ID`  |          | MaxMind account ID, used by `npm run build` only.      |
| `MAX_MIND_LICENSE_KEY` |          | MaxMind license key, used by `npm run build` only.     |
| `PORT`                 | `8080`   | Port the server listens on.                            |
| `LOGGING_LEVEL`        | `info`   | Log level. Logs are JSON lines on the standard output. |
| `APP_NAME`             | `geoapi` | Name of the application in the logs.                   |

## How it works

The code is TypeScript, run directly by Node.js: there is no compilation step. `tsc` is only used to check the types.

| File                           | Role                                                                       |
| ------------------------------ | -------------------------------------------------------------------------- |
| `index.ts`                     | Entry point: opens the database, starts the server, stops it on `SIGTERM`. |
| `src/server.ts`                | The HTTP server (`node:http`, no framework) and its single route.          |
| `src/client-ip.ts`             | Finds the IP address of the caller in a request.                           |
| `src/country-lookup.ts`        | Looks up the country of an IP address in the database.                     |
| `src/config.ts`                | Reads the environment variables of the application.                        |
| `src/logger.ts`                | The logger ([pino](https://getpino.io)).                                   |
| `scripts/download-database.ts` | Downloads the database from MaxMind.                                       |

### Geolocation database

The data is the [GeoLite2 Country](https://dev.maxmind.com/geoip/docs/databases/city-and-country/) database of
MaxMind, in `.mmdb` format, read with the [maxmind](https://www.npmjs.com/package/maxmind) package. It is loaded in
memory when the server starts: the service never calls MaxMind to answer a request.

The database is not in the repository. `npm run build` downloads it into `data/GeoLite2-Country.mmdb`, following the
[direct download method documented by MaxMind](https://dev.maxmind.com/geoip/updating-databases/#directly-downloading-databases),
and checks its SHA-256 checksum. The command fails when the credentials are missing or rejected, or when the download
or the verification fails. The server refuses to start without the database.
