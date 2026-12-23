# Meta ad leads: setup guide

This connects Viraj's Facebook and Instagram lead ads to **Enquiries**, so each lead becomes a
**New enquiry** card within seconds.

You don't need any of this to start. Two ways work on day one, with no setup at Meta:

- **Way 3: Import from Meta.** Download the leads file from Meta and upload it in
  **Enquiries > Import from Meta**.
- **Way 2: a connector tool.** Pabbly, Make or Zapier can send each lead in. Make a key in
  **Settings > Enquiries > Lead sources (connector tools)**.

Use those two while you work through this guide. Nothing is lost while you wait: the import and the
connector skip leads that are already on the board.

## Who needs to do this

Most steps need someone who is **an admin of Viraj's Meta business account** (business.facebook.com)
**and has full control of Viraj's Facebook Page**. If an agency runs the ads, the agency or the
business owner may hold these rights. Find out who that is first.

You also need someone who can change the settings in **Vercel** for this site (for step 7).

## 1. Make the verify token

The verify token is a password you make up. Meta sends it back to check that the webhook is yours.

1. Make a long random string, for example by running `openssl rand -hex 24` in Terminal.
2. Keep it somewhere safe. You'll need it in step 3 (Meta) and step 7 (Vercel).

## 2. Create the Meta app (needs a business admin)

1. Go to **developers.facebook.com**, sign in, and click **My Apps > Create app**.
2. Name it something like `Viraj Enquiries`.
3. When asked for a use case, choose **Other**, then choose the app type **Business**.
4. Pick **Viraj's business account** as the business portfolio.
5. Open **App settings > Basic**:
   - Fill in **Privacy policy URL** (any page on Viraj's website that has a privacy policy).
   - Click **Show** next to **App secret** and copy it. This is `META_APP_SECRET`.
   - Copy the **App ID** too. You'll need it to recognise the app in later steps.

## 3. Add the webhook

1. In the app, click **Add product**, then **Webhooks > Set up**.
2. In the drop-down, choose **Page**, then click **Subscribe to this object**.
3. Fill in:
   - **Callback URL**: `https://viraj-software.vercel.app/api/meta/webhook`, or your own web
     address followed by `/api/meta/webhook`.
   - **Verify token**: the one you made in step 1.
4. Click **Verify and save**.
   - It only works after step 7 is done (the site must already know the verify token).
   - If it fails now, do step 7 first, then come back.
5. In the list of Page fields, find **leadgen** and click **Subscribe**.

## 4. Get a Page access token that doesn't expire (needs a business admin)

Use a **system user**. Its tokens can be set to never expire, unlike normal sign-in tokens.

1. Go to **business.facebook.com > Settings (Business settings) > Users > System users**.
2. Click **Add**, name it `Viraj Enquiries`, and choose the role **Admin**.
3. Click **Assign assets**:
   - **Pages**: Viraj's Page, with **full control** (or at least "Leads" access).
   - **Apps**: the app from step 2, with **full control**.
4. Click **Generate new token**, pick the app, and set **Token expiration** to **Never**. Tick these
   permissions:
   - `leads_retrieval`
   - `pages_manage_ads`
   - `pages_manage_metadata`
   - `pages_read_engagement`
   - `pages_show_list`
5. Copy the token. This is the *system user token*.
6. Swap it for the Page's own token:
   1. Go to **developers.facebook.com/tools/explorer** (Graph API Explorer).
   2. Paste the system user token in **Access token**.
   3. Run `GET me/accounts`.
   4. Find Viraj's Page in the answer and copy two values:
      - `access_token` → this is `META_PAGE_ACCESS_TOKEN` (it doesn't expire either)
      - `id` → this is `META_PAGE_ID`

Keep the tokens and the app secret private. Don't send them by WhatsApp or email. Put them straight
into Vercel (step 7).

## 5. Subscribe the Page to the app

This tells Meta to send this Page's leads to the app.

1. Stay in **Graph API Explorer**, with the **Page access token** from step 4 in **Access token**.
2. Change the method to **POST**.
3. Enter `<META_PAGE_ID>/subscribed_apps?subscribed_fields=leadgen`, using the Page id.
4. Click **Submit**. It should answer `{"success": true}`.

## 6. Allow the app to read leads (Leads Access)

1. In **Business settings**, go to **Integrations > Leads access**.
2. Choose Viraj's Page.
3. Under **CRMs**, make sure the app from step 2 is listed and allowed. If it isn't, click
   **Assign CRMs** and add it.
4. Under **People**, make sure the system user from step 4 has access.

## 7. Add the values in Vercel

1. Open Vercel, go to the project, then **Settings > Environment Variables**.
2. Add these five, for **Production** (and Preview if you use it):

   | Name | Value |
   |---|---|
   | `META_APP_SECRET` | App secret (step 2) |
   | `META_VERIFY_TOKEN` | Your verify token (step 1) |
   | `META_PAGE_ACCESS_TOKEN` | Page access token (step 4) |
   | `META_PAGE_ID` | Page id (step 4) |
   | `META_GRAPH_VERSION` | `v25.0` |

3. Go to **Deployments**, open the menu (⋯) on the latest deployment, and click **Redeploy**.
4. If **Verify and save** in step 3 failed earlier, go back and do it now.
5. In the app, open **Settings > Enquiries**. **Meta ad leads** should now say **Connected**.

## 8. Send a test lead

1. Go to **developers.facebook.com/tools/lead-ads-testing** (Lead Ads Testing Tool).
2. Choose Viraj's Page and a lead form, then click **Create lead**. If there's an old test lead,
   click **Delete lead** first.
3. Click **Track status**. It should show the webhook was sent with the answer **200**.
4. Open **Enquiries**. The test lead should be in **New enquiry**, with the source **Meta ad**.
5. Open **Settings > Enquiries > Forms**. The form now shows up there. Choose:
   - its **firm**
   - whether to hand leads out **turn by turn** to that firm's salespeople
   - where each question's answer goes: Village, Taluka, District, Interested in, or Notes
   - then press **Save form**.

   Until a form has a firm, its leads go to Main Branch with a **Needs a firm** chip.

## If Meta asks for App Review or business verification

Meta sometimes asks you to do one of these before the app may read leads from the public:

- **App Review** for "Advanced access" to `leads_retrieval`
- **Business verification** of Viraj's business account

This depends on how the business account and Page are set up, and Meta changes its rules from time
to time.

- **If it asks:** follow Meta's steps (documents for the business, a short screen recording of how
  leads are used). It can take a few days.
- **In the meantime:** use **Way 2** (a connector tool such as Pabbly, Make or Zapier, which are
  already approved by Meta) or **Way 3** (Enquiries > Import from Meta). Every way leads to the same
  board, and the same lead never makes two cards.

## How the safety nets work

- **When Meta can't be reached** while fetching a lead, the lead stays **Waiting** in
  Settings > Enquiries > Meta ad leads, with the reason. Press **Try again** to retry it now.
- **Every morning around 8:00**, the app tries all Waiting leads again. It also reads the last 3 days
  of leads from every form that has a firm, and adds any that never arrived.
- **Catch up now** in Settings does the same straight away.

## Way 2: what to send from a connector tool

Send a `POST` to `https://<your site>/api/leads/inbound`:

- Put the key in the header `X-Lead-Key`.
- Send a JSON body, for example:

```json
{
  "name": "Ramesh Pawar",
  "phone": "+91 98220 12345",
  "village": "Supe",
  "product": "7 ft rotavator",
  "answers": { "When do you want it?": "This month" },
  "meta_lead_id": "1234567890",
  "form_name": "Rotavator offer - Kharif",
  "campaign_name": "Rotavator Kharif 2026",
  "ad_name": "7 ft rotavator video",
  "created_time": "2026-12-22T09:15:00+05:30"
}
```

`name` and `phone` are needed; the rest is optional. Include `meta_lead_id` whenever the tool has it,
so a lead sent twice never makes two cards. Each key can make at most 60 calls a minute. Switch a key
off in Settings if it's no longer used or may have leaked.
