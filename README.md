# LoadPilot

A local Windows 11 dashboard that repeatedly loads a page **you own** in Chromium and reports load times, errors and stability. Everything runs on your computer; there are no cloud services.

## Set up (PowerShell)

1. Install Node.js 22 or later, then open a new PowerShell window:

   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```

2. In the project folder, install the dependencies and the browser:

   ```powershell
   npm install
   npx playwright install chromium
   ```

3. Start LoadPilot, then open <http://localhost:5173>:

   ```powershell
   npm run dev
   ```

If PowerShell refuses to run `npm` because scripts are disabled, use `npm.cmd` and `npx.cmd` instead.

## Other commands

| Command | Purpose |
|---|---|
| `npm test` | Run all tests. Browser tests are skipped if Chromium is not installed. |
| `npm run build` | Build the server and the UI. |
| `npm start` | Serve the built app at <http://localhost:4000>. Run `npm run build` first. |

## Testing a site other than this computer

`localhost`, `127.0.0.1` and `[::1]` work without any setup. For any other host, you must prove that you own it:

1. Enter the URL on the Load Test page and click **Get token**.
2. Publish the token at `https://<host>/.well-known/loadpilot-verify.txt`. The response must be exactly the token, without a redirect or a trailing line break. To create such a file:

   ```powershell
   Set-Content -Path loadpilot-verify.txt -Value "<token>" -NoNewline -Encoding ascii
   ```

3. Click **Check now**.

Leave the file in place, because LoadPilot checks it again before every run.

## What to expect from a run

- Iterations run one after another on a single page. The time measured is from the start of navigation to the `load` event.
- Requests to any other host are blocked, including redirects and content from a CDN or another subdomain. The log says how many were blocked. There is no setting to turn this off.
- The HTTP cache is not used, so every iteration is an uncached load.
- A run ends early on HTTP 403 or 429, or after the configured number of consecutive failures.
- **Pause** takes effect after the current iteration. **Stop** closes the browser at once, and an interrupted load is not counted.

## Saved test accounts

Choose **Saved test account**, enter a name and click **Record session**. Sign in by hand in the window that opens, then click **Save**. Sign-in pages on another host are blocked, so single sign-on through another site does not work.

> **Warning:** the files in `data/sessions` contain cookies that grant access to the account. Use a test account, never share these files, and delete sessions that you no longer need.

LoadPilot never stores passwords. A session only works on the host it was recorded for.

## Project layout

| Folder | Contents |
|---|---|
| `shared` | Types and limits used by the server and the UI |
| `server` | Express and WebSocket server on `127.0.0.1:4000`, and the Playwright worker |
| `web` | React UI |
| `data` | Tokens, saved sessions and temporary profiles. Created when needed and ignored by Git. |
