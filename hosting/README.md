# Publishing NoradTrack to Hostinger

[GitHub Actions](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml) builds the static explorer for [noradtrack.jacob-alspaw.com](https://noradtrack.jacob-alspaw.com/). The [deployment script](deploy.sh) targets only `~/domains/jacob-alspaw.com/public_html/noradtrack/`. The parent folder serves the portfolio. The catalog refresh runs independently on Hostinger.

## Connect GitHub once

1. Keep a full backup of the existing site. In [hPanel](https://hpanel.hostinger.com/websites), confirm the document root matches [the configured subdomain](site.sh), enable SSH access and locate the SSH details and server fingerprints.
2. From the repository root on macOS or Linux with OpenSSH and [GitHub CLI](https://cli.github.com/) installed, run `bash hosting/setup-hostinger.sh`. Sign into GitHub as the repository owner if prompted. Enter the SSH host, port and username from hPanel.
3. In hPanel, add the **public key** printed by the helper. Check the server fingerprint against hPanel before accepting it. Stop if they differ.
4. The helper checks SSH, rsync and the destination folder. It enables automatic releases and requests a publish from `main` if the workflow is already there. Follow the **Hostinger** job in Actions.

The helper restricts the `production` environment to `main`. It stores five environment secrets, `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_KEY` (a dedicated private key) and `HOSTINGER_KNOWN_HOSTS` (the verified server key). Only the deployment step receives them. Keep credentials out of source control and logs. The account may also have access to other sites, so review workflow and deployment script changes before merging. For key rotation, run the helper again and remove the previous public key from hPanel after a successful release.

## Releases and recovery

- Pushes and pull requests run the application, browser, catalog and deployment tests. On `main`, the workflow saves the tested site for seven days, including the hidden `.htaccess` file. A release downloads that archive and checks that `main` still points to the tested commit.
- Pushes to `main` publish when the [repository variable](https://github.com/jaa134/NoradTrack/settings/variables/actions) `HOSTINGER_AUTO_DEPLOY` is `true`. Set it to `false` to pause automatic releases. Other branches and pull requests cannot publish.
- In **Actions → CI → Run workflow**, choose `main`. Select `checks-only` to test, `check-connection` to also preview the transfer without writing to the site, or `publish` to release even while automatic releases are paused.
- Deployments run one at a time. The job retries transient SSH connection failures before any writes. It uploads assets first, seeds `data/active.csv` only when absent, then publishes the merged `.htaccess` and homepage. Unrelated files and older hashed assets stay in place. Keep server-specific settings outside the NoradTrack markers.
- The live check verifies the new homepage, entry script and styles, both workers and a populated catalog. If the upload or check fails, the job attempts to restore overwritten files from `~/.noradtrack-backups/<run-id>-<attempt>/`. A lost connection can prevent recovery. Check the log before retrying. These backups omit new files and the live catalog. Remove obsolete backups as needed and retain a separate full backup.

## Manual upload

Use a staging domain or preview site to review the build before replacing an existing site. Copy the contents of `.output/public/` (or the unpacked release archive) to the subdomain document root. Preserve the existing `data/active.csv`. The root should contain index.html, _nuxt, textures, data and orbit.svg. No running Node process is required. Use HTTPS for device location, camera access, motion sensors and clipboard support.

Include the hidden .htaccess file from the build. If the site already uses one, merge the rules and preserve its existing configuration. The supplied rules request compression for CSV, JavaScript, CSS and HTML where supported. They allow HTML, JSON and catalog files to revalidate, cache images for a day and keep the build’s hashed scripts and styles for a year. Scope long-term caching to the generated assets if you serve other scripts or styles under the same root.

After upload, check the browser’s Network panel with caching disabled. Verify the response to /data/active.csv has a compressed transfer size and a Cache-Control header that allows revalidation. Hosting or CDN settings may override these directives. If the site returns an error after merging the rules, restore the previous configuration and check the hosting error log.

The starting catalog was downloaded on 19 December 2026. It will age. Preserve the server's fresher data/active.csv on later deployments. The browser keeps the last validated catalog when storage is available and retries a failed download. The saved copy contains public orbital records only.

## Check the explorer

Open Map and switch between Dark, Light and Satellite. The imagery and place labels ship with the site. Choose a location in Radar, select a contact and open Sky. In Tonight, try a seven-day search and change the minimum elevation. Position and forecast workers run on the visitor’s device. These views use the existing orbital catalog and require no additional scheduled jobs.

## Earth imagery

Include the textures/detail directory and all 288 WebP tiles. The site loads local high-resolution images on demand in close views. To check them, switch to Ride, choose Down, then open Layer settings and expand Earth. In Auto or High with Terrain detail enabled at normal speed, look for the High detail status over land.

The optional NASA daily cloud layer is separate from the orbital catalog. It uses two global image requests from the visitor's browser. If the site has a Content Security Policy, allow https://gibs.earthdata.nasa.gov in connect-src for this feature. No extra server task, API key or paid service is required. The app labels the saved observation if the feed is unavailable. Cloud cover is a dated daily illustration. Auroras and lightning are simulations.

## Scheduled data refresh

Place update-catalog.php in a writable private directory outside public_html. The script expects PHP CLI 8.1 or newer with cURL and ctype. For this subdomain, pass the absolute path to its data directory as the first argument. The parent of the subdomain folder serves the portfolio, so keep the script outside both sites. The job requires write access to that directory.

In hPanel, choose the site's Cron Jobs section. Use one job every two hours, for example at minute 17 of every even hour, in UTC. Select the PHP option and the private script if it is next to public_html. A custom command is another option when supplying explicit paths. Substitute the hosting account's actual paths in this example.

```sh
php /home/ACCOUNT/domains/jacob-alspaw.com/update-catalog.php /home/ACCOUNT/domains/jacob-alspaw.com/public_html/noradtrack/data
```

The job requests a compressed CSV and checks the header, required numeric fields, unique positive identifiers, UTC dates and orbital ranges. It requires at least 1,000 records. A replacement must retain at least 90% of the previous count and its median orbit epoch may move back at most six hours. Invalid updates leave the existing file in place. A successful update replaces the file by a same-directory rename.

Keep three small files private beside the script.

| File                   | Use                                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalog-refresh.time` | Records the last attempt before downloading. The lock prevents overlapping jobs and the timestamp blocks attempts less than two hours apart.                                                               |
| `catalog-success.json` | Records the successful run time in UTC, record count and median orbit epoch in Unix milliseconds. Failed attempts leave this record unchanged.                                                             |
| `catalog-review.txt`   | Pauses the job after a non-200 HTTP response. Inspect the status, cron output and [CelesTrak usage policy](https://celestrak.org/usage-policy.php). Resolve the issue before removing this file to resume. |

If the connection fails without an HTTP response, the next eligible scheduled run can try again. An incomplete transfer never replaces the catalog. Keep the regular two-hour schedule. If the existing file itself fails validation, replace it with a known good copy before the next scheduled run.

Verify the first cron output reports an updated record count. Compare `catalog-success.json` and the modification time of `data/active.csv`. In About, the last successful check shows when this browser last validated the catalog. The median orbit epoch measures the age of the underlying data. The browser checks for updates on startup and every two hours while open. Hosting-specific permissions and PHP availability have not been verified inside your account.

## Phone check after upload

Open the HTTPS site directly on a phone. In Tonight, choose your position, then open a pass and go to Finder. Camera uses live time. Compass and Camera request access separately. Check a known direction, use Align N or adjust the field of view if needed, and close Finder to release video. A calendar reminder is downloaded as an event for import. No camera upload, notification service, paid map tiles or separate astronomy server is required.
