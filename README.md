# Pix GeoAPI

Tiny API service that returns the country of the caller, from their IP address.

This is a fork of [risk3sixty/geoapi](https://github.com/risk3sixty/geoapi), maintained by [Pix](https://pix.fr).
The underlying data comes from [geoip-lite](https://www.npmjs.com/package/geoip-lite) and
[MaxMind](https://maxmind.com) GeoLite2 databases.

## Differences with the original project

- The only route is `GET /me`. Looking up an arbitrary IP address (`/:ip`) is not available.
- The response only contains the country. City, region and coordinates are not returned, and the city databases are
  removed at install time.
- CORS is not enabled.

## Usage

```sh
$ curl https://<host>/me
{"country":"FR"}
```

The country is an [ISO 3166-1 alpha-2](https://en.wikipedia.org/wiki/ISO_3166-1_alpha-2) code. When the IP address is
unknown, the response is an empty object:

```sh
$ curl http://localhost:8080/me
{}
```

The IP address is the first one in the `X-Forwarded-For` header, or the address of the connection when the header is
absent. It is never logged.

## Development

Node.js 16 and npm 8 are required (see `.nvmrc` and `engines` in `package.json`).

```sh
$ git clone git@github.com:1024pix/geoapi.git
$ cd geoapi

# MaxMind credentials, needed by npm install (see below)
$ echo "MAX_MIND_ACCOUNT_ID=<account ID>" >> .env
$ echo "MAX_MIND_LICENSE_KEY=<license key>" >> .env

$ npm install

# run tests
$ npm test

# build production files (src/ -> dist/)
$ npm run build

# start server (runs dist/index.js with pm2)
$ npm start
```

### Geolocation database

`npm install` runs a `postinstall` script that:

1. downloads the latest GeoLite2 Country database from MaxMind (`npm run update-geoip-lite-db`);
2. deletes the city databases shipped with `geoip-lite`;
3. builds the application.

The download needs a [MaxMind](https://www.maxmind.com) account ID and license key, in `MAX_MIND_ACCOUNT_ID` and
`MAX_MIND_LICENSE_KEY`. They are read from the environment or from a `.env` file at the root of the project (ignored by
git). The script follows the
[direct download method documented by MaxMind](https://dev.maxmind.com/geoip/updating-databases/#directly-downloading-databases):
Basic Authentication on `download.maxmind.com`, then a redirect to a presigned URL.

The install fails when the credentials are missing or rejected by MaxMind, or when the download fails, so that the
application is never deployed with outdated data. The database is only downloaded again when its checksum has changed.

To install without credentials, skip the script and build by hand. The country database shipped with `geoip-lite`,
which is older, is then used:

```sh
$ npm install --ignore-scripts
$ npm run build
```

### Configuration

| Variable               | Default  | Description                                    |
| ---------------------- | -------- | ---------------------------------------------- |
| `MAX_MIND_ACCOUNT_ID`  |          | MaxMind account ID, used at install time only  |
| `MAX_MIND_LICENSE_KEY` |          | MaxMind license key, used at install time only |
| `PORT`                 | `8080`   | Port the server listens on                     |
| `WEB_CONCURRENCY`      | `1`      | Number of pm2 instances                        |
| `LOGGING_LEVEL`        | `info`   | Log level (logs are JSON on stdout)            |
| `APP_NAME`             | `geoapi` | Name used in logs                              |

## Contributing

### Pull requests

- Pull request titles follow the Pix convention: `[TAG] Title`, where the tag is one of `FEATURE`, `BUGFIX`, `TECH`,
  `BUMP`, `DOC` or `BREAKING`.
- **Always merge with "Squash and merge".** The release only takes into account commits whose title looks like
  `[TAG] Title (#123)`, which is what a squash merge produces. Pull requests merged with a merge commit are ignored and
  no release is created.
- Dependency updates are opened by [Renovate](https://docs.renovatebot.com/).

### Dependencies of the database update script

`scripts/geoip-lite-update-db.mjs` is a modified copy of the update script of `geoip-lite`. The packages it uses
(`async`, `chalk`, `dotenv`, `iconv-lite`, `ip-address`, `lazy`, `rimraf`, `yauzl`) are declared in `dependencies` for that
reason only. They must stay in `dependencies`, because the script runs at install time in production. The script was
written for the major versions used by `geoip-lite`: check that the database update still works before merging a major
update of one of them.

### Release

Releases are created by the `release` GitHub Actions workflow, started by hand. It uses
[semantic-release](https://semantic-release.gitbook.io/) with the shared Pix configuration
([`1024pix/pix-actions`](https://github.com/1024pix/pix-actions/tree/main/release)): it computes the next version from
the commits merged since the last release, updates `CHANGELOG.md` and the version in `package.json`, and creates the
tag and the GitHub release.

| Tag                             | Release |
| ------------------------------- | ------- |
| `BUGFIX`, `BUMP`, `DOC`, `TECH` | patch   |
| `FEATURE`                       | minor   |
| `BREAKING`                      | major   |

## License

MIT
