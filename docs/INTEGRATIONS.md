# Integrations and switching on Tier 2 and Tier 3

## What each tier does
| Tier | Plan | What it adds | Status at launch |
|---|---|---|---|
| 1 | Free | AI chat, voice input, read-aloud | Live |
| 2 | Plus | Chat with Mira on WhatsApp, voice calls with Mira (ElevenLabs), verified peer supporters and mentors who reach out on WhatsApp | Built, off |
| 3 | Pro | Referrals to partner organisations, starting with FUTA Hospital | Built, off ("coming soon") |

## Switching a tier on
Both must agree, so one mistake cannot grant paid features:
1. Vercel env: `FEATURE_PLUS=true` (or `FEATURE_PRO=true`), then redeploy.
2. Database: `update public.plans set active = true where id = 'plus';` (or `'pro'`).
3. Until payments (Phase 9) exist, give pilot users a plan by inserting/updating their `subscriptions` row.

## WhatsApp (Tier 2)
Mira uses the official WhatsApp Business Cloud API. WhatsApp's rules apply: people must opt in, and Mira can only start
a conversation with an approved template. So:
- **Users** connect from their dashboard: they send a one-time code *from their own number*, which proves ownership and
  opens the 24-hour reply window. `STOP` opts out at any time; `START` opts back in; `NEW` starts a new chat.
- **Supporters** (peers, mentors) are added by an administrator at `/admin/network`, who must confirm each person was
  verified and agreed to be contacted. Mira never messages numbers that haven't agreed.
- **Setup:** create a Meta developer app with the WhatsApp product, add and verify a number, create a permanent
  system-user token, then set the webhook callback to `https://<your-site>/api/whatsapp/webhook` using your
  `WHATSAPP_VERIFY_TOKEN`, subscribed to `messages`. Submit one message template for supporter requests
  (two variables: first name, note) and set `WHATSAPP_TEMPLATE_CONTACT_REQUEST` to its name.
- Every webhook is checked against Meta's signature. Messages without a valid one are rejected.
- AI replies on WhatsApp use the same safety layer as the website (crisis wording adds verified contacts).

## Partner organisations (Tier 3)
FUTA Hospital is listed as "coming soon". At `/admin/network`, add its referral email (and optionally WhatsApp number),
set the status to Active once the partnership is confirmed, and referrals open. Add further partners the same way.
Referrals share only what the person agreed to (name, email, optional note).

## Voice calls (ElevenLabs)
See `ELEVENLABS_AGENT_PROMPT.md`. ElevenLabs provides **voice** calls with an AI agent. Human video calls between users
and supporters are a later phase (Daily).

## Supabase health
- Daily keep-alive: `vercel.json` runs `/api/health` every morning, which stops the free tier pausing for inactivity.
- If the project is ever paused, restore it from the Supabase dashboard (Project > Restore).
- Consider the Pro plan before real users arrive: it removes pausing and adds daily backups.
