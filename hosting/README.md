# Publishing NoradTrack to Hostinger

[GitHub Actions](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml) · [Release history](https://github.com/jaa134/NoradTrack/commits/production/) · [Live site](https://noradtrack.jacob-alspaw.com/)

Develop on `main`. Hostinger follows `production`, an independent branch containing the tested static site, public cache rules and satellite catalog. Keep the source, private updater and hosting credentials out of that branch. Never merge the branches.

## Connect the subdomain

**Check the two website roots before connecting Git.** The original NoradTrack folder is `~/domains/jacob-alspaw.com/public_html/noradtrack/`.
The portfolio deploys to its parent, `public_html`. A portfolio release that replaces the whole tree could remove the subdomain.

Use a dedicated website root outside the portfolio deployment directory where possible.
Confirm that the selected root serves `noradtrack.jacob-alspaw.com` and the two deployments cannot overwrite each other.

1. Wait for the first [production release](https://github.com/jaa134/NoradTrack/tree/production). Back up the current site, custom server rules and latest valid `data/active.csv`.
2. In [hPanel](https://hpanel.hostinger.com/websites), manage NoradTrack and open **Advanced → Git**. Follow [Hostinger’s Git instructions](https://www.hostinger.com/support/1583302-how-to-deploy-a-git-repository-in-hostinger/) and keep the portfolio’s connection intact.
3. Use the settings below. Choose **Deploy**, confirm the commit in **All deployments** and open the live site.
4. Set up the [private catalog job](#scheduled-data-refresh) separately.

| Setting              | Value                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GitHub repository    | `jaa134/NoradTrack`                                                                                                   |
| Branch               | `production`                                                                                                          |
| Source directory     | `./`                                                                                                                  |
| Website root         | The folder serving **only** NoradTrack. The original path relative to `jacob-alspaw.com` is `public_html/noradtrack`. |
| Automatic deployment | On                                                                                                                    |

## What runs on each release

The [workflow](../.github/workflows/ci.yml) tests the app, browser flows, catalog tools and publisher on source pushes and pull requests.
A successful push to `main` publishes automatically. GitHub keeps the tested main build for seven days.

1. The publish job downloads the tested archive and [checks the files](verify-release.mjs) again, including the public `.htaccess`.
2. The [publisher](publish-production.sh) selects a catalog and checks that `main` still matches the tested commit. It skips identical trees and appends each new release to `production`.
3. Hostinger pulls `production`. CI [verifies the live site](../docs/ci.md#strict-live-verification), including both workers and the catalog.

### How the publisher selects a catalog

The first release uses the bundled CSV. For later releases the publisher reads the live CSV from Hostinger.
It [compares the median orbit epoch](prepare-catalog.php) of the bundled snapshot, previous release and live file using the scheduled updater’s validation rules.

If the live file is missing, incomplete or older, the publisher keeps the newest valid Git copy.
Only `data/active.csv` can change during this step. The publisher makes no requests to CelesTrak.

### Release controls

- On `main`, [run CI manually](../docs/ci.md#run-a-workflow-manually) with `checks-only`, `publish` or `verify-only`.
- Restrict the `production` environment to `main`. Only the publisher has write access. It uses GitHub’s job token and needs no Hostinger credentials.
- Pushes to `production` skip CI. A direct change to that branch can still trigger Hostinger.

## Verification and recovery

1. Compare the [production commit](https://github.com/jaa134/NoradTrack/commits/production/) in the job log with **All deployments** in hPanel.
2. Check the branch, website root, automatic deployment and caches. Use **Redeploy** if Hostinger needs to pull the same release again.
3. Confirm that `data/active.csv` is current.
4. Run `npm run verify:live` or [choose `verify-only` on `main`](../docs/ci.md#run-a-workflow-manually) to repeat the live checks without publishing.

### Roll back a release

For a routine rollback, revert the source change on `main`. CI will test and publish the result.

If you need to restore the preceding generated files immediately, follow these steps.

1. Pause pushes to `main` and manual publications. Wait for active releases to finish.
2. In a separate checkout of `production`, review the last two commits. The branch history covers generated files only.
3. Revert the latest release with `git revert --no-edit HEAD` and push normally. Never force-push a release.
4. Confirm the deployment in hPanel and repeat the live check.
5. Fix the source on `main` before publishing other changes so the next release preserves the rollback.

## Manual upload

Use a staging domain or preview site to review the build before replacing an existing site. Copy the contents of `.output/public/` (or the unpacked release archive) to the subdomain document root. Preserve the existing `data/active.csv`. Include the icons, `site.webmanifest` and `social-card.jpg` alongside the generated pages, scripts, textures and catalog. No running Node process is required. Use HTTPS for device location, camera access, motion sensors, sharing and clipboard support.

Include the hidden .htaccess file from the build. If the site already uses one, merge the rules and preserve its existing configuration. The supplied rules request compression for text assets where supported. Browsers revalidate the pages, catalog, manifest, JSON, PNG, ICO and JPEG files. They can cache SVG and WebP images for a day and the build’s hashed scripts and styles for a year. Scope long-term caching to the generated assets if you serve other scripts or styles under the same root.

After upload, check the browser’s Network panel with caching disabled. Verify the response to /data/active.csv has a compressed transfer size and a Cache-Control header that allows revalidation. Hosting or CDN settings may override these directives. If the site returns an error after merging the rules, restore the previous configuration and check the hosting error log.

The starting catalog was downloaded on 19 December 2026. It will age. Preserve the server's fresher data/active.csv on later deployments. The browser keeps the last validated catalog when storage is available and retries a failed download. The saved copy contains public orbital records only.

## Check the explorer

Open Map and switch between Dark, Light and Satellite. The imagery and place labels ship with the site. Choose a location in Radar, select a contact and open Sky. In Tonight, try a seven-day search and change the minimum elevation. Position and forecast workers run on the visitor’s device. These views use the existing orbital catalog and require no additional scheduled jobs.

## Earth imagery

Include the entire `textures/surface` directory and the three `textures/lights-*.webp` maps. The 1,152 native tiles serve close views. The `2`, `4` and `8` subdirectories contain 378 additional tiles for wider Globe views. The site requests only the images needed for the current view.

To check the deployment, zoom in on Globe until a region fills the screen. Open Layer settings and expand Earth. In Auto or High with Terrain detail enabled at normal speed, look for the High detail status. Check both edges of the screen, then select the ISS and switch to Ride and Down to verify the native tiles.

The optional NASA daily cloud layer is separate from the orbital catalog. It uses two global image requests from the visitor's browser. If the site has a Content Security Policy, allow https://gibs.earthdata.nasa.gov in connect-src for this feature. No extra server task, API key or paid service is required. The app labels the saved observation if the feed is unavailable. Cloud cover is a dated daily illustration. Auroras and lightning are simulations.

## Scheduled data refresh

Install the current [updater](update-catalog.php) in a writable private directory outside both websites. Use a supported PHP CLI version with cURL and ctype. Check the command-line version separately from the website’s PHP settings. [Hostinger supports version-specific PHP commands](https://www.hostinger.com/ca/tutorials/how-to-check-your-php-version/). For example, run `/opt/alt/php84/usr/bin/php -v` in the terminal to verify PHP 8.4 is installed. Use the same executable in your custom cron command. Pass the absolute path to the subdomain’s writable `data` directory as its first argument.

If you already have a validated catalog, save a copy beside the updater as `catalog-latest.csv` before switching to Git. In hPanel, use a single cron job every five minutes to check for an overwritten or missing CSV. A local restore uses the private copy and can take up to one cron interval after a deployment. The updater still contacts CelesTrak at most once every two hours. Adjust the example paths to match the account and actual website root.

```sh
/opt/alt/php84/usr/bin/php /home/ACCOUNT/domains/jacob-alspaw.com/update-catalog.php /home/ACCOUNT/domains/jacob-alspaw.com/public_html/noradtrack/data
```

The job requests a compressed CSV and checks the header, required numeric fields, unique positive identifiers, UTC dates and orbital ranges. It requires at least 1,000 records. A replacement must retain at least 90% of the previous count and its median orbit epoch may move back at most six hours. Invalid updates leave the existing file in place. A successful update replaces the file by a same-directory rename.

Keep these files private beside the script.

| File                   | Use                                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalog-latest.csv`   | Keeps the last validated public catalog outside the deployment folder so a Git release cannot erase the only copy.                                                                                         |
| `catalog-refresh.time` | Records the last attempt before downloading. The lock prevents overlapping jobs and the timestamp blocks attempts less than two hours apart.                                                               |
| `catalog-success.json` | Records the successful run time in UTC, record count and median orbit epoch in Unix milliseconds. Failed attempts leave this record unchanged.                                                             |
| `catalog-review.txt`   | Pauses the job after a non-200 HTTP response. Inspect the status, cron output and [CelesTrak usage policy](https://celestrak.org/usage-policy.php). Resolve the issue before removing this file to resume. |

If the connection fails without an HTTP response, the next eligible scheduled run can try again. An incomplete transfer never replaces the catalog. If the private copy fails validation, replace it with a known good copy before the next scheduled run.

Verify the first cron output reports an updated record count. Compare `catalog-success.json` and the modification time of `data/active.csv`. In About, the last successful check shows when this browser last validated the catalog. The median orbit epoch measures the age of the underlying data. The browser checks for updates on startup and every two hours while open. Hosting-specific permissions and PHP availability have not been verified inside your account.

## Phone check after upload

Open the HTTPS site directly on a phone. In Tonight, choose your position, then open a pass and go to Finder. Camera uses live time. Compass and Camera request access separately. Check a known direction, turn Compass off to verify manual aiming, and close Finder to release video. A calendar reminder is downloaded as an event for import. No camera upload, notification service, paid map tiles or separate astronomy server is required.
