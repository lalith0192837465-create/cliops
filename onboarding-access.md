# ONBOARDING ACCESS — Grants, Roles, and Guardrails
**Answers: what if we connect the APIs directly and do the setup ourselves, if the agency allows it?**
**Short answer: yes, and it should be a headline feature. But every platform requires the account owner to grant us one identity, once. So the pitch is not "zero setup" — it is "you do one thing, we do the rest."**

> **Status:** §1–§4 (the access model, the three modes, the grant matrix, the guardrails) are valid and unchanged.
> **§5 onward — the actual onboarding sequence the agency experiences — is superseded by `01-DECISIONS/onboarding-watch-mode.md`** (the "Report-First" flow: they drop 2 exports → we build their report → they name the clients → *then* they grant access).
> Build the wizard from `01-DECISIONS/onboarding-watch-mode.md`. Use this file for the access rules only.

**READ FIRST:** `02-BUILD/specs/platforms.md` (platform architecture) → this file (access model) → `01-DECISIONS/onboarding-watch-mode.md` (the onboarding the user actually sees).

---

## 1. The Hard Limit (state this honestly to clients)

No platform lets a vendor silently attach itself to an account. Each one requires the **account owner** to grant **one identity**:

| Platform | The one thing they must do | Who clicks |
|---|---|---|
| Google Ads | Add our Google account to their MCC, **or** accept our MCC link request, **or** paste 1 script | Their admin (1–2 clicks) |
| GA4 | Add our service-account email as **Viewer** at GA4 **account** level | Their GA4 admin (1 paste + 1 click) |
| Search Console | Add our service-account email as a user | Their GSC owner (1 paste + 1 click) |
| Meta | Add our **Business Portfolio ID** as a partner → "View performance" | Their BM admin (bulk-select all accounts) |
| Microsoft / TikTok / LinkedIn / etc. | Click "Connect" on our OAuth screen | Their user (1 click) |

**Everything after that one identity is ours to do.** That is the whole design.

**The pitch, verbatim:**
> "You add us once — one email, one click, per platform. We build the connection, map all 50 of your client accounts, name them for you, and have your first report waiting on the 1st. If you'd rather not touch the permissions yourself, we'll do it on a screen-share call."

---

## 2. Three Setup Modes

### Mode A — Self-Serve (default, $0, async)
The agency does the one identity grant themselves, guided by copy-to-clipboard blocks with our values already filled in.
- **Time:** 3–4 minutes
- **Our time:** 0
- **Best for:** agencies with a competent ops person, and everyone who does not want a stranger in their account.

### Mode B — White Glove (we do it, async)
The agency grants the one identity, then we do the rest. Two ways to do it without a live call:
- **B1 — "Do it now, no call":** they grant the identity and reply to our email with their account roster (see §3). We build the mapping, populate names, set brand colour, and confirm within one business day.
- **B2 — "Watch me do it":** they watch us work. A live setup feed (progress, step by step, with a stop button) plus a 90-second recording of every change we made. Fully async — they open it when they want. **See `01-DECISIONS/onboarding-watch-mode.md` for the full Watch Mode design, the trust contract, and the undo rules.**
- **Time:** agency spends 2 minutes; we spend ~20 minutes.
- **Free during the trial.** After Client #1 pays, this is included in the $800/mo, and it is the reason we win against tools that make clients wire up connectors themselves.

### Mode C — CSV Intake (always works, no permissions at all)
The agency exports a report and uploads it. Our alias mapper handles the columns.
- **Time:** 5 minutes per client
- **Covers every platform on earth, including Meta before Phase 4.5.**
- **This is the fallback that means we are never blocked.** If a client refuses every permission, we still deliver.

### Mode D — Live screen-share (only if they insist)
We walk them through it on a call. Rare. Log every occurrence — if we do this more than twice a month, Modes B1/B2 are failing and need fixing.

### Mode B3 — Watch Mode (the default for Mode B)
The agency grants access, then **watches us do the rest**. A live progress feed, a plain-English trust contract shown before we start ("we never touch budgets, bids, campaigns, or billing"), a stop button, and a 90-second recording of every change afterwards. They can open the feed whenever they like — it does not require them to be present.
This is the strongest trust signal we have, because it answers the one question every agency owner has: *"and what exactly can you break?"*
**Full design: `01-DECISIONS/onboarding-watch-mode.md`.**

---

## 3. What We Need From Them in Mode B1 (one reply, one email)

The agency replies with a single short message containing whatever applies:

```
Agency name:
Brand colour (hex, or "use our logo" + logo file):
Delivery: Slack webhook URL  OR  email
Report day of month (default: 1st)

GOOGLE ADS
  MCC customer ID: 123-456-7890        ← or "I'll grant access instead"
GA4
  GA4 account ID / property IDs (optional — we auto-discover once we have Viewer)
  or: "already added <service account email> as Viewer"
META
  Meta ad account IDs (comma separated)  ← optional, we auto-discover via partner access
  or: "already added your Portfolio ID as partner"
BRAND ASSETS
  Logo file (optional)
  Tone: formal / direct / friendly
```

We then set everything up on our side, push the mapping, and reply with a confirmation + the first report date.

**Note:** if they grant us the Google Ads MCC link request and the GA4 Viewer role, **we do not need any IDs at all.** We auto-discover the entire roster through the APIs. The IDs above are only for clients who would rather not grant access.

---

## 4. Guardrails (non-negotiable — put these in the sales conversation)

We are asking to look at live ad accounts. These rules protect the client, us, and the deal.

1. **Read-only, always.** We request only `Read only` / `Viewer` / `View performance` roles. Never Admin, never Advertiser, never Standard on a client ad account.
2. **We never write to ad platforms.** No budget changes, no bid edits, no campaign toggles, no audience edits. The ingested code is a pure reader. This is verifiable by the client reading our script before running it.
3. **No shared credentials, ever.** We never ask for a Google, Meta, or Microsoft password. If a client offers, we decline in writing and use the identity-grant path instead.
4. **Credentials live server-side only.** Service-account keys and OAuth refresh tokens never touch the browser, never enter a URL, never appear in a report.
5. **Named identity, not a shared one.** Our ops email, our service account, our Portfolio. Every grant is attributable to us and revocable in one click by the client. That is what we sell in the security answer.
6. **Scoped per agency.** Each agency's rows are keyed to its own ingest token. One agency's data is never visible to another, and the public report token exposes exactly one client period.
7. **Written access grant.** The client's agreement states exactly which platforms, which role, and how to revoke. Revocation is one click and takes effect on our next sync.
8. **Audit trail.** Every sync writes to `sources.last_sync_at` and every ingest is logged. If a client asks "what did you see and when," we can answer.

**The one exception we must flag:** if the agency grants our Google account **Standard** access on their MCC so we can create and schedule the script ourselves, that role *can* edit campaigns. We do not use it to write, and we say so plainly. See §5 for the recommended trade.

---

## 5. Google Ads: the two ways to get the script in

| | Agency adds our Google account as **Read only** on their MCC | Agency adds our Google account as **Standard** on their MCC |
|---|---|---|
| Who pastes the script | They do (30 seconds, copy/paste) | **We do it for them** — we log in, create the script, set the schedule |
| Client-side effort | 1 paste | 1 grant, nothing else |
| Risk | Minimal — Read only cannot edit campaigns | Standard *can* edit campaigns. We commit to never writing, and the client can audit the script |
| Recommendation | **Default** | Offer as an explicit opt-in for hands-off agencies, in writing |

**Third option (best of both):** the agency accepts our MCC **link request**. Then our MCC sits above theirs, our own script iterates their accounts, and they never touch the Google Ads UI again. Requires a link request from our MCC + their MCC admin accepting once.

---

## 6. Meta: hands-off for them, but we must go first

Once we have our own Business Portfolio (Phase 4.5), Meta onboarding for a new agency is:
1. We send our **Portfolio ID**.
2. Their BM admin: Settings → Users → Partners → Add → "Give a partner access to your assets" → paste our ID → select **View performance** → assign their ad accounts (bulk-select all of them) → send.
3. Done. We pull every client account from then on.

That is 2 minutes for them, and **zero setup work from them beyond one bulk grant.**

**But we cannot do this until we have our own Meta identity**, which needs a Facebook Business Account, which needs a phone number. That is the $5 prepaid SIM in the roadmap. Until then, Meta clients use Mode C (CSV), which is fully sufficient for the reconciliation report.

**Do not create a throwaway Facebook profile.** Meta's rules forbid shared/inauthentic profiles, and if it is restricted, every agency connected to it loses access at once. If we get a Meta identity, it is a real one with our real business name.

---

## 7. OAuth platforms: the "Connect" button

Microsoft Ads, TikTok, LinkedIn, Reddit, Pinterest, Snap, X, Amazon, Criteo, Taboola all use standard OAuth. The agency sees our name, our logo, and a scope list, then clicks Allow. This is the pattern those platforms expect and expect agencies to be comfortable with.

- **Google is the exception, not the rule.** Google is the one platform where the hosted-intermediary policy pushes us to the script model rather than a shared hosted OAuth credential. See §8.
- **One OAuth app per platform family.** Each with a privacy policy, a logo, and a scope justification page.
- **Refresh tokens stored server-side.** Revocable by the client from their own platform's "Connected Apps" screen — which we put in the sales deck as a trust point.

---

## 8. New fact, verified Nov 2026 — the Google Ads developer token is gone

This changes the spec, so it is worth stating plainly:

- **Google sunset developer tokens on 9 September 2026.** The `developer-token` header is now optional and ignored. Access levels now live on the **Google Cloud project** that issued the credentials: `Test` → `Explorer` → `Basic` → `Standard`.
- **Explorer** reaches production accounts with 2,880 ops/day and is granted **automatically / within minutes** — no MCC needed, no brand verification. **Basic** (15,000 ops/day) needs brand verification, then an automated review. `Standard` is unlimited and needs a manual audit.
- **A new project starts at `Test`** and fails on production accounts with `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` on API v25+.
- **Important policy constraint:** Google prohibits **hosted programmatic intermediaries** — API wrappers, MCP servers, or hosted services that simply re-expose Google Ads API capabilities. Google states agencies need their own Cloud project and their own Ads access. **Our product is exactly that shape if we build it as a hosted Google Ads API wrapper.**
- **Therefore the script model is not just convenient, it is the compliant path.** The agency (or we, with their grant) runs a script under the agency's own credentials; the script posts rows to our ingest endpoint. We hold no shared Google Ads API credential that serves many agencies.

**Consequences for us:**
1. Keep the **MCC script** as the Google Ads path. Do not build a hosted Google Ads API connector.
2. Do **not** apply for a Google Ads Cloud-project access level for a hosted multi-tenant service.
3. Our original "no developer token" decision was right, and the reason is now stronger and more specific.
4. If we ever want a hosted Google Ads path, it must be each agency using its own credentials — which is what the script already is, just executed on our side.

---

## 9. Cost of white-glove, and why it is worth it

Per agency, Mode B costs us roughly:
- 20 minutes of our time to build the mapping and confirm names
- 1 email thread
- $0 in tooling

At $800/mo that is trivially worth it. It is also **the single biggest conversion lever we have**, because every competing tool (Windsor, Coupler, Dataslayer, Supermetrics, Whatagraph) makes the agency do the integration work themselves. Agencies are buying the reporting, not the plumbing. We should be the vendor that removes the plumbing.

**Operational rule:** log every white-glove onboarding. After 5 agencies we will know exactly which steps take the time, and we will turn them into Mode A copy. The goal is that Mode B shrinks toward Mode A, and Mode A is what scales to 100 clients.

---

## 10. Definitions of Done

- [ ] An agency can grant one identity per platform and never touch a permissions screen again.
- [ ] Mode B produces a confirmed client roster with zero client effort beyond the grants.
- [ ] Mode C works for every platform including Meta, with no permission required.
- [ ] Every grant we request is Read only / Viewer / View performance — except the explicitly-opt-in Standard MCC case, which is documented in writing.
- [ ] The sales deck states our access model plainly: one identity, read-only, revocable in one click, per agency.
- [ ] We never hold a shared Google Ads API credential. Google Ads data arrives only via a script run under the agency's own grant.
