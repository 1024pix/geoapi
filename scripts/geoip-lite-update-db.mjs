// fetches and converts maxmind lite databases

var user_agent = 'Mozilla/5.0 (Windows NT 6.1; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/39.0.2171.36 Safari/537.36';

import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';

import async from 'async';
import chalk from 'chalk';
import dotenv from 'dotenv';
import iconv from 'iconv-lite';
import ipAddress from 'ip-address';
import lazy from 'lazy';
import rimrafModule from 'rimraf';
import yauzl from 'yauzl';
import utils from 'geoip-lite/lib/utils.js';

var rimraf = rimrafModule.sync;
var Address6 = ipAddress.Address6;
var Address4 = ipAddress.Address4;
var __dirname = path.dirname(url.fileURLToPath(import.meta.url));

// Load MAX_MIND_ACCOUNT_ID and MAX_MIND_LICENSE_KEY from a local .env file, if there is one.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

var args = process.argv.slice(2);
var accountId = process.env.MAX_MIND_ACCOUNT_ID;
var licenseKey = process.env.MAX_MIND_LICENSE_KEY;
var downloadHost = 'download.maxmind.com';
var maxRedirects = 5;
var geodatadir = args.find(function (arg) {
  return arg.match(/^geodatadir=[\w./]+/) !== null;
});
if (typeof geodatadir === 'undefined' && typeof process.env.GEODATADIR !== 'undefined') {
  geodatadir = 'geodatadir=' + process.env.GEODATADIR;
}
var dataPath = path.resolve(__dirname, '..', 'node_modules', 'geoip-lite', 'data');
if (typeof geodatadir !== 'undefined') {
  dataPath = path.resolve(process.cwd(), geodatadir.split('=')[1]);
  if (!fs.existsSync(dataPath)) {
    console.log(chalk.red('ERROR') + ': Directory does\'t exist: ' + dataPath);
    process.exit(1);
  }
}
var tmpPath = path.resolve(__dirname, '..', 'node_modules', 'geoip-lite', 'tmp');
var countryLookup = {};
var cityLookup = {};
var databases = [
  {
    type: 'country',
    url: 'https://' + downloadHost + '/geoip/databases/GeoLite2-Country-CSV/download?suffix=zip',
    checksum: 'https://' + downloadHost + '/geoip/databases/GeoLite2-Country-CSV/download?suffix=zip.sha256',
    fileName: 'GeoLite2-Country-CSV.zip',
    src: [
      'GeoLite2-Country-Locations-en.csv',
      'GeoLite2-Country-Blocks-IPv4.csv',
      'GeoLite2-Country-Blocks-IPv6.csv'
    ],
    dest: [
      '',
      'geoip-country.dat',
      'geoip-country6.dat'
    ]
  }
];

function mkdir(name) {
  var dir = path.dirname(name);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
  }
}

// Ref: http://stackoverflow.com/questions/8493195/how-can-i-parse-a-csv-string-with-javascript
// Return array of string values, or NULL if CSV string not well formed.
// Return array of string values, or NULL if CSV string not well formed.

function try_fixing_line(line) {
  var pos1 = 0;
  var pos2 = -1;
  // escape quotes
  line = line.replace(/""/, '\\"').replace(/'/g, "\\'");

  while (pos1 < line.length && pos2 < line.length) {
    pos1 = pos2;
    pos2 = line.indexOf(',', pos1 + 1);
    if (pos2 < 0) pos2 = line.length;
    if (line.indexOf("'", (pos1 || 0)) > -1 && line.indexOf("'", pos1) < pos2 && line[pos1 + 1] != '"' && line[pos2 - 1] != '"') {
      line = line.substr(0, pos1 + 1) + '"' + line.substr(pos1 + 1, pos2 - pos1 - 1) + '"' + line.substr(pos2, line.length - pos2);
      pos2 = line.indexOf(',', pos2 + 1);
      if (pos2 < 0) pos2 = line.length;
    }
  }
  return line;
}

function CSVtoArray(text) {
  var re_valid = /^\s*(?:'[^'\\]*(?:\\[\S\s][^'\\]*)*'|"[^"\\]*(?:\\[\S\s][^"\\]*)*"|[^,'"\s\\]*(?:\s+[^,'"\s\\]+)*)\s*(?:,\s*(?:'[^'\\]*(?:\\[\S\s][^'\\]*)*'|"[^"\\]*(?:\\[\S\s][^"\\]*)*"|[^,'"\s\\]*(?:\s+[^,'"\s\\]+)*)\s*)*$/;
  var re_value = /(?!\s*$)\s*(?:'([^'\\]*(?:\\[\S\s][^'\\]*)*)'|"([^"\\]*(?:\\[\S\s][^"\\]*)*)"|([^,'"\s\\]*(?:\s+[^,'"\s\\]+)*))\s*(?:,|$)/g;
  // Return NULL if input string is not well formed CSV string.
  if (!re_valid.test(text)) {
    text = try_fixing_line(text);
    if (!re_valid.test(text))
      return null;
  }
  var a = []; // Initialize array to receive values.
  text.replace(re_value, // "Walk" the string using replace with callback.
    function (m0, m1, m2, m3) {
      // Remove backslash from \' in single quoted values.
      if (m1 !== undefined) a.push(m1.replace(/\\'/g, "'"));
      // Remove backslash from \" in double quoted values.
      else if (m2 !== undefined) a.push(m2.replace(/\\"/g, '"').replace(/\\'/g, "'"));
      else if (m3 !== undefined) a.push(m3);
      return ''; // Return empty string.
    });
  // Handle special case of empty last value.
  if (/,\s*$/.test(text)) a.push('');
  return a;
}

// https-proxy-agent is optional: it is only loaded when a proxy is configured.
var proxyAgent;
if (process.env.http_proxy || process.env.https_proxy) {
  try {
    var HttpsProxyAgent = (await import('https-proxy-agent')).default;
    proxyAgent = new HttpsProxyAgent(process.env.http_proxy || process.env.https_proxy);
  } catch (e) {
    console.error("Install https-proxy-agent to use an HTTP/HTTPS proxy");
    process.exit(-1);
  }
}

function getHTTPOptions(downloadUrl) {
  var options = url.parse(downloadUrl);
  options.headers = {
    'User-Agent': user_agent
  };

  // MaxMind authenticates downloads with Basic Authentication (account ID and license key).
  // The credentials are only sent to MaxMind, never to the host a download is redirected to.
  if (options.hostname === downloadHost) {
    options.headers.Authorization = 'Basic ' + Buffer.from(accountId + ':' + licenseKey).toString('base64');
  }

  if (proxyAgent) {
    options.agent = proxyAgent;
  }

  return options;
}

// MaxMind redirects every download to a presigned URL on another host, so redirects must be followed.
function httpGet(downloadUrl, onResponse, redirectsLeft) {
  if (typeof redirectsLeft === 'undefined') {
    redirectsLeft = maxRedirects;
  }

  var request = https.get(getHTTPOptions(downloadUrl), function (response) {
    var status = response.statusCode;
    var isRedirect = [301, 302, 303, 307, 308].indexOf(status) !== -1;

    if (isRedirect && response.headers.location) {
      response.resume();
      if (redirectsLeft === 0) {
        failDownload('Too many redirects');
      }
      return httpGet(url.resolve(downloadUrl, response.headers.location), onResponse, redirectsLeft - 1);
    }

    if (status !== 200) {
      failDownload('HTTP Request Failed [' + status + ' ' + http.STATUS_CODES[status] + ']');
    }

    onResponse(response);
  });

  request.on('error', function (err) {
    failDownload(err.message);
  });
}

// A failed download must fail the install, otherwise the application is deployed with outdated data.
function failDownload(message) {
  console.log(chalk.red('ERROR') + ': ' + message);
  process.exit(1);
}

function check(database, cb) {
  if (args.indexOf("force") !== -1) {
    //we are forcing database upgrade,
    //so not even using checksums
    return cb(null, database);
  }

  var checksumUrl = database.checksum;

  if (typeof checksumUrl === "undefined") {
    //no checksum url to check, skipping
    return cb(null, database);
  }

  //read existing checksum file
  fs.readFile(path.join(dataPath, database.type + ".checksum"), { encoding: 'utf8' }, function (err, data) {
    if (!err && data && data.length) {
      database.checkValue = data;
    }

    console.log('Checking ', database.fileName);

    function onResponse(response) {
      var str = "";
      response.on("data", function (chunk) {
        str += chunk;
      });

      response.on("end", function () {
        if (str && str.length) {
          if (str == database.checkValue) {
            console.log(chalk.green('Database "' + database.type + '" is up to date'));
            database.skip = true;
          } else {
            console.log(chalk.green('Database ' + database.type + ' has new data'));
            database.checkValue = str;
          }
        } else {
          console.log(chalk.red('ERROR') + ': Could not retrieve checksum for', database.type, chalk.red('Aborting'));
          console.log('Run with "force" to update without checksum');
          process.exit(1);
        }
        cb(null, database);
      });
    }

    httpGet(checksumUrl, onResponse);
  });
}

function fetch(database, cb) {

  if (database.skip) {
    return cb(null, null, null, database);
  }

  var downloadUrl = database.url;
  var fileName = database.fileName;
  var gzip = path.extname(fileName) === '.gz';

  if (gzip) {
    fileName = fileName.replace('.gz', '');
  }

  var tmpFile = path.join(tmpPath, fileName);

  if (fs.existsSync(tmpFile)) {
    return cb(null, tmpFile, fileName, database);
  }

  console.log('Fetching ', fileName);

  function onResponse(response) {
    var tmpFilePipe;
    var tmpFileStream = fs.createWriteStream(tmpFile);

    if (gzip) {
      tmpFilePipe = response.pipe(zlib.createGunzip()).pipe(tmpFileStream);
    } else {
      tmpFilePipe = response.pipe(tmpFileStream);
    }

    tmpFilePipe.on('close', function () {
      console.log(chalk.green(' DONE'));
      cb(null, tmpFile, fileName, database);
    });
  }

  mkdir(tmpFile);

  httpGet(downloadUrl, onResponse);

  process.stdout.write('Retrieving ' + fileName + ' ...');
}

function extract(tmpFile, tmpFileName, database, cb) {
  if (database.skip) {
    return cb(null, database);
  }

  if (path.extname(tmpFileName) !== '.zip') {
    cb(null, database);
  } else {
    process.stdout.write('Extracting ' + tmpFileName + ' ...');
    yauzl.open(tmpFile, { autoClose: true, lazyEntries: true }, function (err, zipfile) {
      if (err) {
        throw err;
      }
      zipfile.readEntry();
      zipfile.on("entry", function (entry) {
        if (/\/$/.test(entry.fileName)) {
          // Directory file names end with '/'.
          // Note that entries for directories themselves are optional.
          // An entry's fileName implicitly requires its parent directories to exist.
          zipfile.readEntry();
        } else {
          // file entry
          zipfile.openReadStream(entry, function (err, readStream) {
            if (err) {
              throw err;
            }
            readStream.on("end", function () {
              zipfile.readEntry();
            });
            var filePath = entry.fileName.split("/");
            // filePath will always have length >= 1, as split() always returns an array of at least one string
            var fileName = filePath[filePath.length - 1];
            readStream.pipe(fs.createWriteStream(path.join(tmpPath, fileName)));
          });
        }
      });
      zipfile.once("end", function () {
        console.log(chalk.green(' DONE'));
        cb(null, database);
      });
    });
  }
}

function processLookupCountry(src, cb) {
  function processLine(line) {
    var fields = CSVtoArray(line);
    if (!fields || fields.length < 6) {
      console.log("weird line: %s::", line);
      return;
    }
    countryLookup[fields[0]] = fields[4];
  }

  var tmpDataFile = path.join(tmpPath, src);

  process.stdout.write('Processing Lookup Data (may take a moment) ...');

  lazy(fs.createReadStream(tmpDataFile))
    .lines
    .map(function (byteArray) {
      return iconv.decode(byteArray, 'latin1');
    })
    .skip(1)
    .map(processLine)
    .on('pipe', function () {
      console.log(chalk.green(' DONE'));
      cb();
    });
}

function processCountryData(src, dest, cb) {
  var lines = 0;

  function processLine(line) {
    var fields = CSVtoArray(line);

    if (!fields || fields.length < 6) {
      console.log("weird line: %s::", line);
      return;
    }
    lines++;

    var sip;
    var eip;
    var rngip;
    var cc = countryLookup[fields[1]];
    var b;
    var bsz;
    var i;
    if (cc) {
      if (fields[0].match(/:/)) {
        // IPv6
        bsz = 34;
        rngip = new Address6(fields[0]);
        sip = utils.aton6(rngip.startAddress().correctForm());
        eip = utils.aton6(rngip.endAddress().correctForm());

        b = Buffer.alloc(bsz);
        for (i = 0; i < sip.length; i++) {
          b.writeUInt32BE(sip[i], i * 4);
        }

        for (i = 0; i < eip.length; i++) {
          b.writeUInt32BE(eip[i], 16 + (i * 4));
        }
      } else {
        // IPv4
        bsz = 10;

        rngip = new Address4(fields[0]);
        sip = parseInt(rngip.startAddress().bigInteger(), 10);
        eip = parseInt(rngip.endAddress().bigInteger(), 10);

        b = Buffer.alloc(bsz);
        b.fill(0);
        b.writeUInt32BE(sip, 0);
        b.writeUInt32BE(eip, 4);
      }

      b.write(cc, bsz - 2);

      fs.writeSync(datFile, b, 0, bsz, null);
      if (Date.now() - tstart > 5000) {
        tstart = Date.now();
        process.stdout.write('\nStill working (' + lines + ') ...');
      }
    }
  }

  var dataFile = path.join(dataPath, dest);
  var tmpDataFile = path.join(tmpPath, src);

  rimraf(dataFile);
  mkdir(dataFile);

  process.stdout.write('Processing Data (may take a moment) ...');
  var tstart = Date.now();
  var datFile = fs.openSync(dataFile, "w");

  lazy(fs.createReadStream(tmpDataFile))
    .lines
    .map(function (byteArray) {
      return iconv.decode(byteArray, 'latin1');
    })
    .skip(1)
    .map(processLine)
    .on('pipe', function () {
      console.log(chalk.green(' DONE'));
      cb();
    });
}

function processCityData(src, dest, cb) {
  var lines = 0;

  function processLine(line) {
    if (line.match(/^Copyright/) || !line.match(/\d/)) {
      return;
    }

    var fields = CSVtoArray(line);
    if (!fields) {
      console.log("weird line: %s::", line);
      return;
    }
    var sip;
    var eip;
    var rngip;
    var locId;
    var b;
    var bsz;
    var lat;
    var lon;
    var area;

    var i;

    lines++;

    if (fields[0].match(/:/)) {
      // IPv6
      var offset = 0;
      bsz = 48;
      rngip = new Address6(fields[0]);
      sip = utils.aton6(rngip.startAddress().correctForm());
      eip = utils.aton6(rngip.endAddress().correctForm());
      locId = parseInt(fields[1], 10);
      locId = cityLookup[locId];

      b = Buffer.alloc(bsz);
      b.fill(0);

      for (i = 0; i < sip.length; i++) {
        b.writeUInt32BE(sip[i], offset);
        offset += 4;
      }

      for (i = 0; i < eip.length; i++) {
        b.writeUInt32BE(eip[i], offset);
        offset += 4;
      }
      b.writeUInt32BE(locId >>> 0, 32);

      lat = Math.round(parseFloat(fields[7]) * 10000);
      lon = Math.round(parseFloat(fields[8]) * 10000);
      area = parseInt(fields[9], 10);
      b.writeInt32BE(lat, 36);
      b.writeInt32BE(lon, 40);
      b.writeInt32BE(area, 44);
    } else {
      // IPv4
      bsz = 24;

      rngip = new Address4(fields[0]);
      sip = parseInt(rngip.startAddress().bigInteger(), 10);
      eip = parseInt(rngip.endAddress().bigInteger(), 10);
      locId = parseInt(fields[1], 10);
      locId = cityLookup[locId];
      b = Buffer.alloc(bsz);
      b.fill(0);
      b.writeUInt32BE(sip >>> 0, 0);
      b.writeUInt32BE(eip >>> 0, 4);
      b.writeUInt32BE(locId >>> 0, 8);

      lat = Math.round(parseFloat(fields[7]) * 10000);
      lon = Math.round(parseFloat(fields[8]) * 10000);
      area = parseInt(fields[9], 10);
      b.writeInt32BE(lat, 12);
      b.writeInt32BE(lon, 16);
      b.writeInt32BE(area, 20);
    }

    fs.writeSync(datFile, b, 0, b.length, null);
    if (Date.now() - tstart > 5000) {
      tstart = Date.now();
      process.stdout.write('\nStill working (' + lines + ') ...');
    }
  }

  var dataFile = path.join(dataPath, dest);
  var tmpDataFile = path.join(tmpPath, src);

  rimraf(dataFile);

  process.stdout.write('Processing Data (may take a moment) ...');
  var tstart = Date.now();
  var datFile = fs.openSync(dataFile, "w");

  lazy(fs.createReadStream(tmpDataFile))
    .lines
    .map(function (byteArray) {
      return iconv.decode(byteArray, 'latin1');
    })
    .skip(1)
    .map(processLine)
    .on('pipe', cb);
}

function processCityDataNames(src, dest, cb) {
  var locId = null;
  var linesCount = 0;

  function processLine(line) {
    if (line.match(/^Copyright/) || !line.match(/\d/)) {
      return;
    }

    var b;
    var sz = 88;
    var fields = CSVtoArray(line);
    if (!fields) {
      //lot's of cities contain ` or ' in the name and can't be parsed correctly with current method
      console.log("weird line: %s::", line);
      return;
    }

    locId = parseInt(fields[0]);

    cityLookup[locId] = linesCount;
    var cc = fields[4];
    var rg = fields[6];
    var city = fields[10];
    var metro = parseInt(fields[11]);
    //other possible fields to include
    var tz = fields[12];
    var eu = fields[13];

    b = Buffer.alloc(sz);
    b.fill(0);
    b.write(cc, 0);//country code
    b.write(rg, 2);//region

    if (metro) {
      b.writeInt32BE(metro, 5);
    }
    b.write(eu, 9);//is in eu
    b.write(tz, 10);//timezone
    b.write(city, 42);//cityname

    fs.writeSync(datFile, b, 0, b.length, null);
    linesCount++;
  }

  var dataFile = path.join(dataPath, dest);
  var tmpDataFile = path.join(tmpPath, src);

  rimraf(dataFile);

  var datFile = fs.openSync(dataFile, "w");

  lazy(fs.createReadStream(tmpDataFile))
    .lines
    .map(function (byteArray) {
      return iconv.decode(byteArray, 'utf-8');
    })
    .skip(1)
    .map(processLine)
    .on('pipe', cb);
}

function processData(database, cb) {
  if (database.skip) {
    return cb(null, database);
  }

  var type = database.type;
  var src = database.src;
  var dest = database.dest;

  if (type === 'country') {
    if (Array.isArray(src)) {
      processLookupCountry(src[0], function () {
        processCountryData(src[1], dest[1], function () {
          processCountryData(src[2], dest[2], function () {
            cb(null, database);
          });
        });
      });
    } else {
      processCountryData(src, dest, function () {
        cb(null, database);
      });
    }
  } else if (type === 'city') {
    processCityDataNames(src[0], dest[0], function () {
      processCityData(src[1], dest[1], function () {
        console.log("city data processed");
        processCityData(src[2], dest[2], function () {
          console.log(chalk.green(' DONE'));
          cb(null, database);
        });
      });
    });
  }
}

function updateChecksum(database, cb) {
  if (database.skip || !database.checkValue) {
    //don't need to update checksums cause it was not fetched or did not change
    return cb();
  }
  fs.writeFile(path.join(dataPath, database.type + ".checksum"), database.checkValue, 'utf8', function (err) {
    if (err) console.log(chalk.red('Failed to Update checksums.'), "Database:", database.type);
    cb();
  });
}

if (!accountId || !licenseKey) {
  console.log(chalk.red('ERROR') + ': Missing MAX_MIND_ACCOUNT_ID or MAX_MIND_LICENSE_KEY');
  process.exit(1);
}

rimraf(tmpPath);
mkdir(tmpPath);

async.eachSeries(databases, function (database, nextDatabase) {

  async.seq(check, fetch, extract, processData, updateChecksum)(database, nextDatabase);

}, function (err) {
  if (err) {
    console.log(chalk.red('Failed to Update Databases from MaxMind.'), err);
    process.exit(1);
  } else {
    console.log(chalk.green('Successfully Updated Databases from MaxMind.'));
    if (args.indexOf("debug") !== -1) console.log(chalk.yellow.bold('Notice: temporary files are not deleted for debug purposes.'));
    else rimraf(tmpPath);
    process.exit(0);
  }
});
