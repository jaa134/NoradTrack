# Publishing NoradTrack to Hostinger

[GitHub Actions](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml) · [Release history](https://github.com/jaa134/NoradTrack/commits/production/) · [Live site](https://noradtrack.jacob-alspaw.com/)

Develop on `main`. Hostinger follows `production`, an independent branch containing the tested static site, public cache rules and satellite catalog. Keep the source, private updater and hosting credentials out of that branch. Never merge the branches.

## Connect the subdomain

1. Wait for the first [production release](https://github.com/jaa134/NoradTrack/tree/production). Back up the current subdomain files, any custom server rules and the latest valid `data/active.csv` before connecting Git. Hostinger can replace the contents of its target directory.
2. **Check the two website roots.** The existing NoradTrack folder is `~/domains/jacob-alspaw.com/public_html/noradtrack/`. The portfolio deploys to its parent, `public_html`. If a portfolio release replaces that whole tree, it can remove the subdomain. Use a separate website root outside the portfolio deployment directory where possible. Confirm that the selected root serves `noradtrack.jacob-alspaw.com` and that the two deployments cannot overwrite each other before continuing.
3. In [hPanel](https://hpanel.hostinger.com/websites), manage the NoradTrack site and open **Advanced → Git**. Follow [Hostinger’s Git instructions](https://www.hostinger.com/support/1583302-how-to-deploy-a-git-repository-in-hostinger/) to grant access to this repository. Leave the portfolio's connection intact.
4. Use the settings below. Choose **Deploy**, confirm the commit in **All deployments** and open the live site. Set up the [private catalog job](#scheduled-data-refresh) separately.

| Setting              | Value                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GitHub repository    | `jaa134/NoradTrack`                                                                                                   |
| Branch               | `production`                                                                                                          |
| Source directory     | `./`                                                                                                                  |
| Website root         | The folder serving **only** NoradTrack. The original path relative to `jacob-alspaw.com` is `public_html/noradtrack`. |
| Automatic deployment | On                                                                                                                    |

## What runs on each release

- The [workflow](../.github/workflows/ci.yml) checks source pushes and pull requests. It tests the app, browser flows, catalog updater and publisher. On `main` it saves the tested static site for seven days.
- The publish job downloads the same archive and [verifies it](verify-release.mjs) again, including the exact public `.htaccess`. The first release uses the bundled catalog.
- On subsequent releases the [publisher](publish-production.sh) reads the public CSV from Hostinger immediately before publishing. It [selects the newest valid catalog](prepare-catalog.php) by median orbit epoch across the bundled snapshot, previous release and live site. It uses the scheduled updater’s validation rules and keeps the newer validated Git copy if the live file is missing, incomplete or older. Only `data/active.csv` can change in this step. The publisher makes no requests to CelesTrak.
- The publisher checks that `main` still matches the tested commit, skips identical trees and appends each new build to `production`. Only this job has write access. It uses GitHub’s job token. No Hostinger credentials are required in GitHub.
- Hostinger pulls updates to `production`. The first run creates the branch so you can connect it in hPanel. Starting with the next publish, CI waits about three minutes for the live homepage, JavaScript, styles, both workers and catalog. If verification fails, the release stays in Git for inspection.
- Set the [repository variable](https://github.com/jaa134/NoradTrack/settings/variables/actions) `HOSTINGER_AUTO_DEPLOY` to `true` to publish successful pushes to `main` or `false` to pause. In **Actions → CI → Run workflow** on `main`, choose `checks-only` or `publish`. Manual publishing works while automatic publication is paused. Keep the `production` environment restricted to `main`.
- Pushes to `production` skip CI. A direct change to that branch can still trigger Hostinger.

## Verification and recovery

If GitHub published but the site hasn't updated, compare the release commit with **All deployments** in hPanel. Check the selected branch, subdomain root, automatic deployment and caches. Use **Redeploy** to pull the existing release again. From the main checkout, verify the live site against the latest release without publishing anything.

```bash
git fetch origin production
release=$(mktemp -d)
git archive origin/production | tar -x -C "$release"
node hosting/verify-release.mjs "$release" --live
```

To roll back, revert the source change on `main` and let the checks run again. For an urgent rollback, pause automatic publication from `main`, wait for active jobs to finish and use a separate checkout of `production`. Review the previous release, revert the latest release commit with `git revert --no-edit HEAD` and push normally. Fix `main` before resuming automatic releases. Avoid force pushes. Release history only covers generated files.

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
