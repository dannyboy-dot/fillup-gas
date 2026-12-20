# Fill Up setup checklist

These are the steps that need **you**: creating accounts, adding a payment method, and handling keys. Claude can't do them for you. Where a command is shown, Claude can run it once you've signed in, except the ones that paste a key or passcode. Those are always yours.

Keep the keys and the passcode out of chat, email and the repo.

## 1. Google Cloud: a new billing account and project (you)

1. In the Google Cloud Console, open **Billing → Manage billing accounts → Create account**. Name it "Fill Up" and add a payment method. It must be a **new** billing account, because the free 1,000 station searches a month are per billing account, and your existing one already uses Maps/Places.
2. Create a project with the ID **`fillup-gas`** and link it to the new "Fill Up" billing account.
3. In **APIs & Services → Library**, enable:
   - Places API (New)
   - Cloud Billing API
   - Cloud Pub/Sub API
   - Cloud Functions API
   - Cloud Run Admin API
   - Cloud Build API
   - Eventarc API
4. In **APIs & Services → Credentials → Create credentials → API key**:
   - Under **API restrictions**, choose "Restrict key" and tick only **Places API (New)**.
   - Leave application restrictions at "None", because the key is only used by the Cloudflare Worker, never in a browser.
   - Copy the key somewhere safe for step 4.

## 2. Google Cloud: limits so it can't run up a bill (you)

1. **Rate limit.** Go to **Google Maps Platform → Quotas** and pick **Places API (New)**. Find the **Nearby Search** per-minute limit and set it to the lowest value it allows (aim for 2). If there's a per-day limit, set it to **30**.
2. **$1 budget.** Go to **Billing → Budgets & alerts → Create budget** on the **Fill Up** billing account:
   - Scope: project `fillup-gas`
   - Amount: **$1**
   - Under "Manage notifications", tick **Connect a Pub/Sub topic to this budget** and create the topic **`fillup-budget`** in project `fillup-gas`.

## 3. Google Cloud: the kill switch (you sign in, Claude runs the rest)

The kill switch is the small function in `killswitch/`. When spending goes over $1, it unlinks billing from the project, so Google refuses requests instead of charging.

```bash
brew install --cask google-cloud-sdk
```

```bash
gcloud auth login
```

```bash
gcloud config set project fillup-gas
```

```bash
gcloud functions deploy fillup-killswitch --gen2 --region=us-central1 --runtime=python312 --trigger-topic=fillup-budget --entry-point=stop_billing --set-env-vars=PROJECT_ID=fillup-gas --source=killswitch
```

The function needs permission to unlink billing:

1. Note the service account the deploy prints. It's usually `PROJECT_NUMBER-compute@developer.gserviceaccount.com`.
2. Go to **Billing → Account management** on the Fill Up billing account, then **Add principal**.
3. Give that service account the **Billing Account Administrator** role.

**Test it once:**

```bash
gcloud pubsub topics publish fillup-budget --message='{"costAmount": 2, "budgetAmount": 1}'
```

After a minute, **Billing** for the project should show "This project has no billing account". Link the Fill Up billing account back to `fillup-gas` by hand.

## 4. Cloudflare: the station server (you sign in and paste secrets)

1. Create a free Cloudflare account.
2. Pick the **friends' passcode**: something you can text to friends, like three random words.
3. From the `fillup/worker` folder:

```bash
npm install --save-dev wrangler
```

```bash
npx wrangler login
```

```bash
npx wrangler kv namespace create COUNTER
```

Claude copies the printed `id` into `worker/wrangler.toml`. Then you paste the secrets when asked:

```bash
npx wrangler secret put GOOGLE_API_KEY
```

```bash
npx wrangler secret put PASSCODE
```

```bash
npx wrangler deploy
```

The deploy prints a `https://fillup-stations.<you>.workers.dev` address. Claude puts it in `app/app.js`.

## 5. EIA: the forecast data key (you)

1. Register at **eia.gov/opendata** (free). The key arrives by email.
2. Once the GitHub repo exists, store it as a repo secret. Paste the key when asked:

```bash
gh secret set EIA_API_KEY --repo dannyboy-dot/fillup-gas
```

## 6. Friends

Send friends the app link and the passcode. On iPhone: open the link in Safari, tap **Share → Add to Home Screen**, then open it from the home screen and enter the passcode once.

To change the passcode later, run `npx wrangler secret put PASSCODE` again. Everyone gets asked for the new one the next time they open the app.
