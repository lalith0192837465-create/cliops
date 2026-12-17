# Make.com Setup Guide for CLiops Ingest

This guide walks you through setting up Make.com scenarios to pull data from your ad platforms and send it to CLiops. You only need to do this **once per platform**.

## What you'll need

- A Make.com account (free tier: ~1,000 credits/month, 2 active scenarios)
- Your CLiops **ingest URL** and **ingest token** (shown once after onboarding)
- Access to each ad platform (Google Ads, Meta, GA4, GSC)

## Overview

For each platform, you'll create a scenario that:
1. Connects to the platform via Make's OAuth (we never see your credentials)
2. Pulls aggregated daily metrics per account
3. POSTs the data to your CLiops ingest endpoint

---

## Step 1: Get your ingest kit

After completing onboarding in CLiops, you received:
- **ingestToken**: A long random string (shown **only once** — save it!)
- **ingestUrls**: One URL per platform, e.g.:
  - `https://your-app.com/api/ingest/google_ads`
  - `https://your-app.com/api/ingest/meta`
  - `https://your-app.com/api/ingest/ga4`
  - `https://your-app.com/api/ingest/gsc`

---

## Step 2: Create a scenario for each platform

### Option A: Import the blueprint (fastest)
1. Download `make/blueprint-generic.json` from this folder
2. In Make: **Scenarios → Create a new scenario → Import** → select the file
3. For each platform module: click **Add connection** → sign in with your ad account
4. Update the **HTTP module** at the end with your `ingestUrl` and `ingestToken`
5. Save and run once to test

### Option B: Build from scratch (below)

---

## Platform: Google Ads

**Make module**: `Google Ads > Get a report`

1. **Add module** → Search "Google Ads" → **Get a report**
2. **Connection**: Click "Add" → Sign in with your Google Ads account (OAuth)
3. **Report type**: `ACCOUNT_PERFORMANCE_REPORT`
4. **Date range**: `Last month` (or your choice)
5. **Fields to include**:
   - `Date`
   - `AccountDescriptiveName` (→ `account_name`)
   - `CustomerId` (→ `account_ref`, remove dashes)
   - `CampaignId` (→ `campaign_id`)
   - `CampaignName` (→ `campaign_name`)
   - `Cost` (→ `spend`, in micros → divide by 1,000,000)
   - `Impressions` (→ `impressions`)
   - `Clicks` (→ `clicks`)
   - `Conversions` (→ `conversions`)
   - `ConversionValue` (→ `conversion_value`)
6. **Schedule**: Monthly on the 1st at 02:00 (or weekly on Monday)

> **Note**: The Google Ads module returns cost in **micros** (1/1,000,000). Add a **Tools > Set variable** module after the report to convert: `spend = Cost / 1000000`.

---

## Platform: Meta (Facebook/Instagram Ads)

**Make module**: `Facebook Ads > Get Insights`

1. **Add module** → Search "Facebook Ads" → **Get Insights**
2. **Connection**: Click "Add" → Sign in with your Meta Business account (OAuth)
2. **Account**: Select your Ad Account
3. **Level**: `account` (for account-level) or `campaign` (for campaign-level)
4. **Date range**: `Last month` (or your choice)
5. **Fields** (account-level):
   - `date_start` (→ `date`)
   - `account_id` (→ `account_ref`)
   - `account_name` (→ `account_name`)
   - `spend` (→ `spend`)
   - `impressions` (→ `impressions`)
   - `clicks` (→ `clicks`)
   - `actions` → filter for `offsite_conversion` → `conversions`
   - `action_values` → `conversion_value`
5b. **Fields** (campaign-level): add `campaign_id`, `campaign_name`
6. **Schedule**: Monthly on the 1st at 02:30 (or weekly)

> **Tip**: Use **Tools > Iterator** if pulling multiple accounts, then **Aggregator** to combine into one array.

---

## Platform: GA4 (Google Analytics 4)

**Make module**: `Google Analytics 4 > Run Report`

1. **Add module** → Search "Google Analytics 4" → **Run Report**
2. **Connection**: Click "Add" → Sign in with your Google account (OAuth)
3. **Property ID**: Your GA4 property ID (e.g., `123456789`)
4. **Date range**: `Last month`
5. **Dimensions**: `date`, `sessionDefaultChannelGroup` (optional)
6. **Metrics**:
   - `sessions` (→ `sessions`)
   - `totalUsers` (→ `users`)
   - `screenPageViews` (optional)
7. **Schedule**: Monthly on the 2nd at 02:00 (or weekly)

> **Note**: GA4 doesn't have ad spend. This provides session/user data that enriches the ad data. The `account_ref` is your GA4 Property ID.

---

## Platform: GSC (Google Search Console)

**Make module**: `Google Search Console > Search Analytics`

1. **Add module** → Search "Google Search Console" → **Search Analytics**
2. **Connection**: Click "Add" → Sign in with your Google account (OAuth)
3. **Site URL**: Your verified site (e.g., `https://example.com/`)
4. **Date range**: `Last month`
5. **Dimensions**: `date`, `query` (optional), `page` (optional)
6. **Metrics**:
   - `clicks` (→ `clicks`)
   - `impressions` (→ `impressions`)
   - `ctr` (optional)
   - `position` (optional)
7. **Schedule**: Monthly on the 3rd at 02:00 (or weekly)

> **Note**: GSC provides organic search data. The `account_ref` is your site URL.

---

## Step 3: The HTTP Module (same for all platforms)

Add this as the **last module** in every scenario:

1. **Add module** → **HTTP** → **Make a request**
2. **URL**: Your platform-specific ingest URL (e.g., `https://your-app.com/api/ingest/google_ads`)
3. **Method**: `POST`
4. **Headers**:
   - `Authorization`: `Bearer {{your_ingest_token}}`
   - `Content-Type`: `application/json`
5. **Body type**: `Raw` → `JSON`
6. **Request content**:

```json
{
  "account_ref": "{{platform_account_id}}",
  "rows": [
    {
      "date": "{{date}}",
      "campaign_id": "{{campaign_id}}",
      "campaign_name": "{{campaign_name}}",
      "spend": {{spend}},
      "impressions": {{impressions}},
      "clicks": {{clicks}},
      "conversions": {{conversions}},
      "conversion_value": {{conversion_value}},
      "sessions": {{sessions}},
      "users": {{users}},
      "revenue": {{revenue}}
    }
  ]
}
```

> **Important**: Map each field from the platform module's output. Use `{{ }}` for Make variables. Omit fields the platform doesn't provide (they'll default to 0).

7. **Parse response**: Yes (JSON)

---

## Step 4: Test it

1. **Run the scenario once** (click "Run once" in Make)
2. Check the HTTP module's output — should return:
```json
{
  "received": 30,
  "upserted": 30,
  "skipped": 0,
  "account_status": "mapped"
}
```
3. In CLiops, call `GET /api/status/[agencyId]` (with your admin secret):
```bash
curl -H "x-admin-secret: YOUR_ADMIN_SECRET" \
  https://your-app.com/api/status/YOUR_AGENCY_ID
```
4. Verify:
   - `last_ingest_at` shows today's timestamp
   - `data_fresh_through` shows the latest metric date
   - `accounts` array shows your account with `account_status: "mapped"`

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| 401 Unauthorized | Check `ingestToken` is correct and matches exactly |
| 400 Invalid platform | URL must match exactly: `/api/ingest/google_ads` etc. |
| 413 Payload too large | Reduce date range or split into multiple runs |
| Rows skipped | Check date format (YYYY-MM-DD), no negative numbers |
| `account_status: "unmapped"` | Go to CLiops mapping UI and confirm the account match |

---

## Schedule recommendations

| Platform | Frequency | Suggested time |
|----------|-----------|----------------|
| Google Ads | Monthly on 1st | 02:00 UTC |
| Meta | Monthly on 1st | 02:30 UTC |
| GA4 | Monthly on 2nd | 02:00 UTC |
| GSC | Monthly on 3rd | 02:00 UTC |

Staggering avoids rate limits. Weekly is also fine if you need fresher data.

---

## Security notes

- **We never see your ad platform passwords** — OAuth happens entirely in Make
- **Your ingest token** is like a password — treat it as secret, rotate if compromised
- **All data flows**: Platform → Make (your account) → CLiops (your endpoint)
- **No MCC scripts, service accounts, or CSV uploads** needed

---

## Next steps

Once all 4 scenarios run successfully:
1. CLiops will have daily metrics for each account
2. The mapping UI will show detected accounts — confirm them
3. Reports will generate automatically each month

For help, check the CLiops docs or contact support.
