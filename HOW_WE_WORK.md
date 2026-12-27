# How we work

The playbooks a coding agent reads before each job-search task. They are written for one setup, so
replace anything in `<angle brackets>` with your own. Some scripts named here are personal helpers
that are not part of this repository; treat those steps as a description of the method.

## Rules for every task
**Asks:** anything about jobs, referrals or outreach

1. Run `portal.py today`, then read the playbook for the task.
2. Say which skill or script is being used.
3. Before contacting anyone, run `portal.py check`. It covers every account and channel.
4. Use only facts from `job-search/profile/PROFILE.md`.
5. Send only with the shared senders (`li_batch.js`, `dm.js`, `reply.js`, `send_email.js`): they record each message before the click. Sending any other way: `portal.py sending to=.. account=..` first, then `portal.py confirm <id>`.
6. Record every result in the portal straight away. Do not edit generated files.

**Limits:** decide your minimum pay, joining date and city order, and write them here: `<pay>`, `<joining date>`, `<cities>`.

**Approval:** nothing is sent or submitted without your yes. Replies to people are always shown to you first.

**Lessons:** keep few browser tabs open and reuse one signed-in profile. Never put passwords in the portal. Do not open inboxes unless asked.

## LinkedIn messages to founders
**Asks:** "message 20 founders", "text people we have not approached"

1. List people not yet contacted. Prefer the sector and city you want, or a headline that says hiring.
2. Research every company on the web first. A headline alone is not enough.
3. Write from `job-search/template.md`: an opening line about what their company does, what you build, when you can join, three reasons, portfolio link.
4. Write reasons as outcomes in a confident builder voice. Do not list the tech stack.
5. Pick the resume version that fits the role.
6. Show 5 full messages. Send after approval.
7. Put `queue.json` (with the company for each person) in `job-search/outreach/<batch>/`, dry-run 2, then send in the background.
8. Report who got it and who was skipped.

**Limits:** about 20 messages a day, 15-35 seconds apart. Stop on any LinkedIn security check.

**Lessons:** message only 1st-degree connections. Read an older thread before writing again. Do not call yourself an expert; show it through what you built. A connection request is sent with no note.

## Cold email to founders and HR
**Asks:** "send emails", "founder emails"

1. Send only to a founder's own address, `careers@`, `jobs@`, `hr@` or a named recruiter. Never `info@`, `hello@`, `contact@` or `support@`. Founders first; about 30% of a batch may be hiring addresses. One person per company.
2. `portal.py check` each address and company.
3. Research the company, write a custom email from the template (founder and HR styles differ), attach the matching resume.
4. Put `emails.json` in `job-search/outreach/<batch>/`, run `--dry`, then send. One browser window per account.
5. Check for bounces and record them.

**Limits:** 20 emails a day per account. Warm up new accounts (for example 5 a day, then 10, then 20). Pause an account on any provider warning.

**Lessons:** send only published or verified addresses. In one batch, 9 of 16 pattern-guessed addresses bounced. Record each send at once or someone gets the same mail twice. Run the bounce check again a few minutes after the last send.

## Referrals
**Asks:** "ask for a referral", "follow up on referrals"

1. For an opening from the last 14 days, look for a connection at the company before applying.
2. Ask with the job link or ID and the resume attached.
3. Put `job=<id>` in `queue.json` so it is recorded as a referral, then set the job to `referral=asked`.
4. No referral after 2 days: apply directly. If someone promised one, do not apply first.
5. No connection: find 5-10 people from public sources and email them.

**Lessons:** a company can have several LinkedIn pages; check each. Check the job is still live before sending its ID.

## Follow-ups
**Asks:** "follow up", "who has not replied"

1. First follow-up at day 4 on LinkedIn, day 5 on email.
2. No reply on LinkedIn: send the same message by email with the resume.
3. One short nudge about five days later, then stop.
4. Any reply on any channel stops the reminders: `portal.py replied <person>`.

**Lessons:** follow up from the account that sent the first email. Run at most two mail accounts at once.

## Apply on job sites
**Asks:** "apply in volume"

1. Check the tracker for earlier applications.
2. Dry run, then run for the chosen site.
3. Count an application only when the site itself confirms it.
4. A question with no known answer goes to "needs you". Never guess.
5. `portal.py sync`, then report what was applied, skipped and why.

**Limits:** about 5 per site, 100 a day over all sites.

**Lessons:** read only the job description, not warnings or adverts on the page. Try one application by hand before scripting a new site.

## Apply on company sites
**Asks:** "auto apply", "find and apply", "raise my ATS score", "captcha forms"

1. Find and rank openings.
2. Prepare 10: one ATS resume per job, fill every form, submit nothing.
3. Save factual answers; ask the person once for the rest, then prepare again.
4. Read the answers and screenshots for every job that passed the dry run.
5. Submit only prepared jobs.
6. Refill captcha forms at the end, one per tab, for the person to solve and submit.
7. Report status.

**Limits:** 100 a day over all sites, at most 2 per company.

**Approval:** the person does captchas, legal declarations, self-ratings and personal stories.

**Lessons:** add to a resume only skills you can defend in an interview. Some companies reject AI-written answers. Always read the filled form before submitting: partial matches have picked the wrong gender, salary and country.

## Resume for a job
**Asks:** "tailor my resume"

1. Save the job description.
2. Start from the closest version and change only what the job asks for.
3. Add only skills that are in your profile.
4. Check the PDF: one page, readable, working links. Show it before it is used.

## Find companies and emails
**Asks:** "find founders"

1. Start with known sources: startup news and directory pages, YC company pages, the company's own site.
2. Remove non-tech, closed and large companies. Confirm the office address.
3. Founder email first, HR second.
4. Add the good ones to the portal. Nothing is sent from this step.

**Lessons:** respect sites that block automated reading. Same-name companies give wrong founders, so check the website first. Published founder emails are rare.

## Find and check a founder's email
**Asks:** "find founder emails", "verify this email"

1. Confirm the founder's full name, that they still work there, and the mail domain.
2. `portal.py check <company>` and leave out anyone already contacted.
3. Look in order: the portal, the company's site, public GitHub commits with a company address, then a mail server check.
4. Label each address published, verified, likely, guess or none. Show the list before writing anything.

**Limits:** work addresses from public sources only. No personal addresses, leaked data or people-search tools.

**Lessons:** test a made-up address first; if the server accepts it, a check proves nothing. Verified means the mailbox exists, not that it belongs to that person. A Gravatar account does not prove an address still works. Two bounces in a batch: stop and recheck the rest. The mail server check needs outgoing port 25, which many home connections block.

## Interview practice
1. Read the job and company from the portal.
2. Ask one question at a time and wait for the answer.
3. Grade it like a senior interviewer, then show a sharper answer.

## Status and progress
1. Answer from the portal only.
2. Keep LinkedIn messages, emails, referrals and applications as separate counts.
3. Say what is confirmed and what is not.

## Contribute to open source
**Asks:** "fix a bug for", "make a PR"

1. Pick a small real bug you can reproduce and explain. Check nobody else is working on it.
2. Read the contributing guide, including any rule about AI tools, and follow it.
3. Run the tests before changing anything. Reproduce the bug, then find the root cause.
4. Write the failing test first, then make the smallest fix. No unrelated edits.
5. Three checks: the test fails before and passes after; a second reviewer tries to break it; it still passes on a fresh copy.
6. Read the change until you can explain what was wrong, why this fixes it and what could go wrong.
7. Answer reviews within a day. Never claim a test was run when it was not. Report security holes privately.
