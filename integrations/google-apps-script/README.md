# Google Sheet auto-sync

The store is the source of truth. Each saved invoice change queues a snapshot of the invoice data and reports. The Netlify backend sends it to the configured Apps Script deployment and retries failed deliveries. Store users do not grant Google permissions after login. The script owner grants spreadsheet access once during deployment.

1. In the Apps Script project associated with the supplied deployment URL, install `Code.gs`. If the project already has handlers used by another integration, preserve that behavior by routing the `saraSyncChallenge` GET and signed snapshot POST to these handlers instead of adding duplicate `doGet` or `doPost` functions.
2. In the Apps Script project's Script Properties, set `SARA_SYNC_SPREADSHEET_ID` to the existing linked spreadsheet's ID and `SARA_SHEET_SYNC_KEY` to the same signing key configured for the production Netlify function. The key must be a strong, randomly generated secret of at least 32 characters. Do not put the secret in the script source, a URL, or the repository.
3. Update the existing web-app deployment to a new version so its URL stays the same. Run it as the deployment owner, with web-app access set to **Anyone** so the Netlify server can reach it without an interactive Google session. The script still refuses writes without the matching signature and can write only to the configured spreadsheet.
4. Publish the store changes, then save a test invoice change and check that the store status becomes **Synced**. No spreadsheet writes are performed just by deploying the store. A production invoice change starts the first export; deployment previews do not send exports.

The export replaces data in columns A–Z of the ten named store-managed tabs, including removing stale rows when invoices are deleted. Make a backup if those tabs contain manual edits you need to preserve. The script does not import edits made directly in Google Sheets.
