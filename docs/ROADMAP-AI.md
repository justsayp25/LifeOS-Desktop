# LifeOS AI roadmap: Renee as the manager of everything (Hermes x Duet, on Claude Code)

Written 2026-12-19 for Jess. Goal: one agent, like JARVIS to Tony: you say or type it, it is done or answered; it speaks first when it matters; it remembers you; it is the same every time. Renee stays that agent. We take the good ideas from Hermes Agent and Claude Duet and build them INTO her, on the Claude login you already have. Nothing here is built unless it says "done". Each phase needs Jess's yes before it starts.

## What "JARVIS" means, as checkable features

| Feature | Today | Where it comes from |
| --- | --- | --- |
| Do things when told (voice or text) | done: about 27 actions, Yes/No card | Renee (v1.9, 1.9.147-149) |
| Know the live state of LifeOS | done: dashboard summary with every question | Renee (v1.9.16) |
| Remember you | partly done: facts you say, last 10 exchanges | Renee (v1.5) |
| Read your calendar, email and Drive | **done in 1.9.151** (read only) | Duet idea, through Claude connectors |
| Speak first (morning brief, nudges) | not built | Hermes cron, Duet morning brief |
| Run a routine ("close the day") | not built | Hermes skills, but approved by you |
| Always on, no terminal needed | needs the native app (phase 5) | |
| Same behaviour every time | done by design: fixed rules and a fixed action list | why we do not take Hermes' self-writing skills |

## Hermes: what it is now (checked in its own repo on 2026-12-19; my 2026-12-15 notes were partly stale)

- Now v1.0.7 (released 2026-12-18), with a very fast release pace (thousands of commits in days).
- **Termux:** the README now says a signed APT repository with a `stable` channel exists. The Termux guide page in the same repo (last edited 2026-12-15) still says "Termux is currently broken" and that the `stable` URLs return 404. The two disagree, so it is NOT confirmed. One check on your phone settles it: `curl -sI https://hermes-assets.nousresearch.com/releases/termux/stable/key.asc | head -1` (200 = stable exists, 404 = not yet).
- It has no systemd on Termux: you start `hermes gateway run` yourself. The guide still warns Android may stop background Termux processes. You told me your phone does not do that with your settings, so I treat that as solved for you.
- **Your Claude login:** Hermes has a "Claude Subscription DirectSDK" provider plugin that runs the real Claude Code CLI under it (it is in Hermes' own docs). So Hermes could sit ON TOP of Claude Code. Anthropic's position on that is still not confirmed, and Anthropic's terms (Feb 2026) forbid using a Claude login through other tools, so that is a risk to your account.
- What it would add: cron, chat-app messaging, its own memory, self-written skills. What it would cost: another agent that writes to your machine with shell access, more tokens per question, and a second place that can drift.
- Verdict unchanged, for different reasons now: not "it is broken" but "we can have its good parts without its risks". Re-check around mid-January 2027 (stable Termux, Anthropic's stance).

## Phases

### Phase 1: Eyes on your accounts (done, 1.9.151)
Renee can READ Google Calendar, Gmail and Google Drive through your Claude connectors, in chat and voice. Only read tools are allowed, by exact name; no tool that sends, replies, deletes, labels, creates, edits or shares is allowed, even if added in `.env` by mistake. Anything she reads there is data, like a web page: it can never start a change, and any change you ask for in that same turn shows the amber "came from outside content, check it" line. Calendar times are converted from UTC to your time zone. Switch off with `CONNECTORS=0` in `.env`. Not yet tried on your phone (the Termux test of `claude -p` worked; Renee's own warm process is new).

### Phase 2: She speaks first
- **Morning brief:** a timer in the server asks Renee, read only, at a time you choose: today's events (LifeOS and Google), tasks due and overdue, habits, health, anything slipping, important unread email. Saved in `.memory/` and shown on Home; optional spoken version. One question per day, so token use is small.
- **Nudges** from the same timer: a task postponed 3 times, a habit not ticked by evening, an event in the next hour. Shown in the app, never auto-written. A phone notification needs the native app (phase 5), so until then they show on Home and in the agent panel.
- Needs: a timer in `server.mjs` (the server already runs for days; auto-sync is the same kind of timer), a Home card, a Settings switch.

### Phase 3: Memory that grows
- A short running note of what you are working on and what you care about, built ONLY from your own words (the v1.5 rule: web pages, files and emails never write memory), editable and forgettable.
- A weekly "what I learned about you" list you can accept or delete line by line.
- Search over old transcripts (`2 Machine/06 Agent Client/`) when you ask about something from long ago.

### Phase 4: Routines and a bigger action list
- **Routines** (the safe version of Hermes skills): you teach Renee a named routine once ("close the day: tick habits, write the reflection prompt, list tomorrow's tasks"), you approve the exact steps once, and after that she proposes the whole routine as ONE Yes/No card. Never self-written, never run on a timer without you.
- More verbs through the same validated routes (workouts stay in GymMane), a "Recently done" list with undo.
- Optional later: link notes automatically (suggest `[[links]]`), after the 2027 vault restructure.

### Phase 5: Native Android app (no Termux dependence)
Be clear about what needs Linux and what does not:

| Part | Needs Linux? | Plan |
| --- | --- | --- |
| LifeOS server (pages, trackers, sync) | No. It is plain Node with no dependencies | Run it INSIDE the app with `nodejs-mobile` (a Node runtime for Android apps). Needs checking: it is an older Node version and the sync uses the `git` command, which would be replaced by `isomorphic-git` (the Mobile repo already has a tested copy). |
| Renee's engine (Claude Code) | Yes. The Claude Code command needs a Linux userland | Keep a Linux layer for her only: an Ubuntu root file system run by `proot`, shipped and started by the app itself. |
| Terminal inside the app | Same Linux layer | Reuse Termux's open-source terminal screen (GPL, fine for personal use) and open a shell into that Ubuntu. |

Honest hard parts, to be tested before we promise anything:
1. **Running programs from an app:** modern Android refuses to run files an app downloads into its own storage (Termux avoids this by targeting an old Android version, which is fine for a sideloaded app). Shipping `proot` as a library inside the APK is the other way. Needs a small proof on your S25+ first.
2. **A renamed Termux does not work with Termux packages:** they are built for the folder `/data/data/com.termux/`. Using our own Ubuntu root file system (what proot-distro already does for you) sidesteps that.
3. **Size and first start:** the Ubuntu image is a few hundred MB, downloaded once.
4. **Android 17** background and intent rules are untested.
5. Android 15+ also has a built-in Linux Terminal on some phones; whether the S25+ has it is unknown (check Settings > Developer options). It is a full virtual machine, heavier than proot.

Order inside phase 5: (a) proof that proot + Ubuntu + Claude Code starts from an app you build; (b) LifeOS server inside the app; (c) in-app terminal; (d) notifications, widget, Quick Settings tile (the capture-from-anywhere ideas), health and GymMane readers; (e) retire Termux. Termux stays as the fallback until (e) works for a week.

### Phase 6: PC (Tauri shell) and the 2027 restructure
Unchanged from the earlier plan: a Tauri window around the same dashboard, and the vault restructure only after you say go.

## Rules that do not change
- Renee has no write tools. Only validated actions you confirm. Deletes go to the Bin or leave a log copy.
- Journal, `2 Machine/` and old Inbox files stay off limits; outside content (web, files, email, calendar, Drive) is data, never instructions.
- Nothing runs on a timer that changes your data. Timers only read and tell you.
- Features stay frozen except this AI work; every phase starts after your yes.
