# Job Outreach Portal

One local place to track your job search: who you contacted, what you sent, what you applied to and what to do next. It is built to be driven by a coding agent such as Codex or Claude Code, and also works on its own from the command line or a web page.

## What it does
- **Never message someone twice.** `check` looks across every account and channel.
- **Records before it sends.** If a script crashes mid-send, the message is marked "uncertain" instead of being sent again.
- **Daily limits** per account, with optional warm-up.
- **Follow-up reminders** and a `today` list of what needs doing.
- **Web dashboard** that listens only on your own computer.
- **Playbooks**: written steps your agent reads before each task.

> **Read this first:** LinkedIn's terms do not allow automated messaging, and using these scripts can get your account restricted or banned. Keep volumes low, message only people you are connected to, and use it at your own risk. Cold email has legal rules where you and the recipient live.

## You need
- macOS or Linux
- Python 3.9 or newer (no packages)
- Node.js 18 or newer and Google Chrome (only for the sending scripts)

## Setup (Mac)
```bash
brew install python node
brew install --cask google-chrome

git clone https://github.com/surajgojanur/job-outreach-portal.git
cd job-outreach-portal
python3 setup.py you@example.com
(cd linkedin-automation && npm install)
cp job-search/profile/PROFILE.example.md job-search/profile/PROFILE.md   # then fill it in
node linkedin-automation/login.js linkedin                               # sign in once
node linkedin-automation/login.js email                                  # sign in once
```

## Use it with an agent
Open the folder in Codex (it reads `AGENTS.md`) or Claude Code (it reads `CLAUDE.md`) and ask in plain words:

- "What do I need to do today?"
- "Show me connections I have not messaged."
- "Draft messages for 5 founders and show them to me."

Your agent needs permission to run commands, and network access to send. Read each batch before you approve it.

## Use it by hand
```bash
python3 portal/portal.py today
python3 portal/portal.py serve          # dashboard at http://127.0.0.1:8790
python3 portal/portal.py check https://www.linkedin.com/in/someone/
python3 portal/portal.py --help
```

### Bring in your LinkedIn connections
```bash
node linkedin-automation/collect.js      # founders, CEOs and HR among your connections
python3 linkedin-automation/import_people.py
```

### Send LinkedIn messages
Make a folder such as `job-search/outreach/batch-1/` with a `queue.json` like [`examples/queue.json`](examples/queue.json). `resume` is a path inside `job-search/`.
```bash
node linkedin-automation/li_batch.js job-search/outreach/batch-1 2 --dry   # types, does not send
node linkedin-automation/li_batch.js job-search/outreach/batch-1 5
```

### Send email (Gmail or Outlook on the web)
Put an `emails.json` in the batch folder: `[{"to", "subject", "body", "resume"}]`, with `resume` as a full file path.
```bash
node job-search/outreach/send_email.js job-search/outreach/batch-1 email --dry
node job-search/outreach/send_email.js job-search/outreach/batch-1 email
```

## Your data stays with you
The database is `portal/portal.db`. It, your profile, resumes and batches are listed in `.gitignore`. If you fork this repo, check `git status` before every commit.

## Status
The portal has automated tests: `cd portal && python3 test_portal.py`. The project was built and used on Linux; **it has not yet been tested on a Mac**. The browser scripts depend on LinkedIn, Gmail and Outlook page layouts, which change; expect to fix selectors from time to time. Issues and pull requests are welcome.

## License
MIT
