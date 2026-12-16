# ONBOARDING — Report-First and Watch Mode
**Status: PROPOSAL — your call before Dec 9.** Supersedes §5+ of `02-BUILD/specs/onboarding-access.md`.

---

## The idea

**"Let us do it. You watch. Stop us any time."**

The agency grants one identity per platform. Then we do the whole setup — discover accounts, match them to clients, name them, apply branding, build the first report, set delivery — and they watch the whole thing happen.

**They never sit there.** The watch is a live feed they can open later. It is async by default.

---

## Why this is the right pitch

Agencies are not afraid of vendors. They are afraid of **consequences**. The account that bills their client. The ad account that spends their client's money. The one mistake that ends the retainer.

Every competitor's pitch is "connect your accounts." Every agency's internal reaction is *"and then what can you break?"*

**"Watch us do it" answers the only question that matters.** It converts a trust problem into a visibility problem. They do not need to trust us. They need to *see*.

---

## The trust contract (shown BEFORE setup starts)

This is the single most important screen in the product. Plain words. Nothing hidden.

### We will READ
- Ad accounts, campaigns, spend, clicks, impressions, conversions
- GA4 traffic, sessions, revenue, key events
- Search Console clicks and impressions

### We will WRITE (and only this)
- Client names on the reports
- Your brand color and logo
- Your report schedule
- Your Slack webhook or email destination

### We will NEVER TOUCH
- Budgets
- Bids
- Campaign settings, names, or status
- Ad copy or creative
- Audiences, targeting, or conversion actions
- Billing or payment methods
- Anything that spends money

### You can undo all of it
- Stop us at any point (the feed has a stop button)
- Revoke our access with one click on your side
- We delete everything we created

**No agency owner will say yes to "connect your ads account" until they see that list.** This list is the pitch.

---

## Stage 3 — Access (they click once per platform)

One link → a page that lists **only the platforms they actually use** (we know from Stage 0). Each card has the exact steps, pre-filled:

| Platform | The one action |
|---|---|
| Google Ads | Link our MCC ID, or paste our script |
| GA4 / Search Console | Add `opsdesk-reader@opsdesk-prod.iam.gserviceaccount.com` as a Viewer |
| Slack | Post one webhook URL |

**No API keys.** We never ask for one, and we never ask them to generate one. Our access comes from their grant, not their key. If they prefer to click it themselves instead of us, that is fine — but they still just grant a named identity.

---

## Stage 4 — Watch Mode (we work, they watch)

They click **Start setup**. A session page opens.

```
SETUP · Acme Digital                    [ Stop setup ]

✓ Connected to Google Ads MCC          34 client accounts found
✓ Connected to GA4                      11 properties found
⟳ Matching accounts to clients          27 of 34 matched
○ Naming clients
○ Applying your brand color
○ Building the first report
○ Sending to Slack #client-reports

Started 4 min ago · 1 action waiting for you
```

**Every step streams in live.** Poll every 2 seconds. No page reload.

### The "waiting for you" step
Sometimes a step needs a human. Two cases only:
1. **A client name we are not sure about.** We show our best guess with a confidence bar. They approve or correct it.
2. **Something looks wrong.** We flag it and stop that step.

Everything else runs without them.

### When it finishes
They get, in one message:
- The live link to the report
- **A 90-second recording** of exactly what we did, screen by screen
- A plain list of every change we made ("Named 34 accounts, set your brand color #0F4C81, connected Slack, sent the first report to #client-reports")
- **The undo button**

They can watch the recording later. They do not need to be present.

---

## Two ways to run it

| | Watch Mode | Live Assist |
|---|---|---|
| Format | Live feed + recording | We drive on a screen-share call |
| Agency time | Open when they want | Must attend |
| Our time | ~20 min | ~45 min + scheduling |
| Use it when | Default (95%) | They explicitly ask, or they're stuck twice |

**Live Assist is not a scheduled meeting we sell.** It is an escalation. We cap it and log every occurrence. If it happens more than twice a month, Watch Mode is failing and we fix Watch Mode.

---

## The rest of the flow (unchanged from the report-first design)

| Stage | Who | Time | What happens |
|---|---|---|---|
| 0 · Drop | Agency | 2 min | Send 2 exports. Or a screenshot. We accept anything. |
| 1 · Draft report | Us | 20 min | We build their real report in 24h. Clients named "Client A" and "Client B". |
| 2 · Name them | Agency | 2 min | One table. We guess. They fix the wrong ones. **The only form in the whole flow.** |
| 3 · Access | Agency | 3 min | One click per platform. |
| 4 · Watch Mode | Us | 20 min | We do everything. They watch. |
| 5 · Live + branded | Us | 10 min | Brand color from their logo. Switch to live data. Delivery on. |

**Agency time: ~7 minutes, spread over 2–3 days. All async.**
**Our time: ~50 minutes per agency.**

---

## What happens if they never grant access

They still get monthly reports from CSV. Still a paying customer. **Most "messy" agencies will live on CSV and never care.** Live connectors are the upgrade, not the foundation.

---

## What to build (and what to stop building)

| Stop building | Start building |
|---|---|
| Agency dashboard with charts | A setup-session feed page |
| Multi-step onboarding wizard | The trust-contract screen |
| Self-serve "connect accounts" flow | Pre-filled grant cards (3 platforms max) |
| Hand-typed client names | Name-guesser + confidence bar |
| | Brand color from their logo |
| | 90-second setup recording |
| | Undo button |

**V1 has no agency dashboard.** The portal is for onboarding only. The product is the report plus Slack or email delivery.

---

## The pitch, in the client's words

> "Send us two clients' exports. You'll have a real executive report within 24 hours.
> Then you grant us read-only access — one click per platform — and we set up the rest. You can watch us do it the whole time, and stop us if something looks wrong. Or do the one click yourself. Either way, you see everything we changed and you can undo it."

---

## Build impact

Add to the API contract:
- `POST /api/setup/start` → `{ sessionToken }`
- `GET /api/setup/[sessionToken]` → `{ steps: [{ label, status, at, detail }], waitingOn }` (poll every 2s)
- `POST /api/setup/[sessionToken]/stop` → abort

Add to Day 11–12 of the build. One table, one polling page, one stop button. About half a day.
